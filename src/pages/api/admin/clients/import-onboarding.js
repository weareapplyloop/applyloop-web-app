import { ApiError, requireAdmin } from '../../../../lib/auth/requireAdmin';
import {
  buildGoogleSheetCsvUrl,
  mapExternalOnboardingRow,
  parseCsvRecords,
} from '../../../../lib/onboarding/parseExternalOnboarding';
import { getOnboardingQuestionsForAnswers } from '../../../../shared/config/clientOnboardingQuestions';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  try {
    const { supabase } = await requireAdmin(req);
    const {
      mode = 'csv',
      sheetUrl = '',
      csvText = '',
      rows = [],
      dryRun = false,
      autoSubmit = false,
    } = req.body || {};

    let rawRecords = [];

    if (mode === 'sheet_url') {
      const exportUrl = buildGoogleSheetCsvUrl(sheetUrl);
      if (!exportUrl) {
        throw new ApiError(
          400,
          'Enter a valid Google Sheets URL (e.g., https://docs.google.com/spreadsheets/d/...).'
        );
      }

      const sheetResponse = await fetch(exportUrl, {
        headers: { Accept: 'text/csv,text/plain,*/*' },
      });

      if (!sheetResponse.ok) {
        throw new ApiError(
          400,
          'Unable to fetch the Google Sheet. Ensure link sharing is set to "Anyone with the link can view".'
        );
      }

      const fetchedCsv = await sheetResponse.text();
      if (fetchedCsv.trim().startsWith('<!DOCTYPE html') || fetchedCsv.trim().startsWith('<html')) {
        throw new ApiError(
          400,
          'Google returned a sign-in page instead of CSV. Share the sheet with "Anyone with the link can view" or upload a CSV export.'
        );
      }

      rawRecords = parseCsvRecords(fetchedCsv);
    } else if (mode === 'csv') {
      rawRecords = parseCsvRecords(csvText);
    } else if (mode === 'json' && Array.isArray(rows)) {
      rawRecords = rows;
    } else {
      throw new ApiError(400, 'Select a valid import mode (sheet_url, csv, or json).');
    }

    if (!rawRecords.length) {
      throw new ApiError(400, 'No onboarding rows were found to import.');
    }

    const mapped = rawRecords.slice(0, 200).map((row, index) => ({
      rowNumber: index + 2,
      ...mapExternalOnboardingRow(row),
    }));

    const emails = [
      ...new Set(mapped.map((item) => item.email).filter(Boolean)),
    ];

    if (!emails.length) {
      throw new ApiError(
        400,
        'No email column was detected. Include an "Email" or "Email Address" column to match ApplyLoop clients.'
      );
    }

    const { data: profiles, error: profilesError } = await supabase
      .from('profiles')
      .select('id, email, full_name, role')
      .eq('role', 'user_client');

    if (profilesError) {
      throw new ApiError(500, 'Unable to load client profiles for matching.');
    }

    const profileByEmail = new Map(
      (profiles || []).map((p) => [String(p.email || '').toLowerCase(), p])
    );

    const matchedProfiles = emails
      .map((em) => profileByEmail.get(em))
      .filter(Boolean);

    const matchedUserIds = matchedProfiles.map((p) => p.id);

    const [{ data: clients }, { data: existingForms }] =
      matchedUserIds.length > 0
        ? await Promise.all([
            supabase
              .from('clients')
              .select('id, user_id, resume_path')
              .in('user_id', matchedUserIds),
            supabase
              .from('client_onboarding_forms')
              .select('id, user_id, answers, status')
              .in('user_id', matchedUserIds),
          ])
        : [{ data: [] }, { data: [] }];

    const clientByUserId = new Map((clients || []).map((c) => [c.user_id, c]));
    const formByUserId = new Map((existingForms || []).map((f) => [f.user_id, f]));

    const results = [];
    const now = new Date().toISOString();

    for (const item of mapped) {
      if (!item.email) {
        results.push({
          rowNumber: item.rowNumber,
          email: '',
          status: 'skipped',
          reason: 'Missing email address',
          fieldsCount: 0,
        });
        continue;
      }

      const profile = profileByEmail.get(item.email);
      if (!profile) {
        results.push({
          rowNumber: item.rowNumber,
          email: item.email,
          status: 'unmatched',
          reason: 'No ApplyLoop client account matches this email',
          fieldsCount: Object.keys(item.answers).length,
        });
        continue;
      }

      const fieldKeys = Object.keys(item.answers);
      if (!fieldKeys.length) {
        results.push({
          rowNumber: item.rowNumber,
          email: item.email,
          clientName: profile.full_name,
          status: 'skipped',
          reason: 'No recognized onboarding columns found in row',
          fieldsCount: 0,
        });
        continue;
      }

      if (dryRun) {
        results.push({
          rowNumber: item.rowNumber,
          email: item.email,
          clientName: profile.full_name,
          country: item.answers.primaryCountry || '',
          status: 'ready',
          fieldsCount: fieldKeys.length,
          fields: fieldKeys,
        });
        continue;
      }

      const existingForm = formByUserId.get(profile.id);
      const client = clientByUserId.get(profile.id);
      const mergedAnswers = {
        ...(existingForm?.answers || {}),
        ...item.answers,
        _importSource: mode === 'sheet_url' ? 'google_sheets' : 'csv_import',
        _importedAt: now,
      };
      const questions = getOnboardingQuestionsForAnswers(mergedAnswers);
      const nextStatus =
        existingForm?.status === 'submitted'
          ? 'submitted'
          : autoSubmit && client?.resume_path
            ? 'submitted'
            : 'in_progress';

      const { error: upsertError } = await supabase
        .from('client_onboarding_forms')
        .upsert(
          {
            user_id: profile.id,
            answers: mergedAnswers,
            current_question: questions.length,
            status: nextStatus,
            started_at: now,
            last_saved_at: now,
            ...(nextStatus === 'submitted' ? { submitted_at: now } : {}),
          },
          { onConflict: 'user_id' }
        );

      if (upsertError) {
        results.push({
          rowNumber: item.rowNumber,
          email: item.email,
          clientName: profile.full_name,
          status: 'error',
          reason: 'Database save failed',
          fieldsCount: fieldKeys.length,
        });
        continue;
      }

      const profilePatch = {};
      if (item.answers.fullName) profilePatch.full_name = item.answers.fullName;
      if (item.answers.phone) profilePatch.phone = item.answers.phone;
      if (item.answers.primaryCountry) profilePatch.country = item.answers.primaryCountry;
      if (Object.keys(profilePatch).length > 0) {
        await supabase.from('profiles').update(profilePatch).eq('id', profile.id);
      }

      if (client?.id) {
        const clientPatch = {};
        if (item.answers.linkedinUrl) clientPatch.linkedin_url = item.answers.linkedinUrl;
        if (item.answers.portfolioUrl) clientPatch.portfolio_url = item.answers.portfolioUrl;
        if (Object.keys(clientPatch).length > 0) {
          await supabase.from('clients').update(clientPatch).eq('id', client.id);
        }
      }

      results.push({
        rowNumber: item.rowNumber,
        email: item.email,
        clientName: profile.full_name,
        country: item.answers.primaryCountry || '',
        status: 'imported',
        onboardingStatus: nextStatus,
        fieldsCount: fieldKeys.length,
      });
    }

    const summary = {
      totalRows: results.length,
      matched: results.filter((r) => ['ready', 'imported'].includes(r.status)).length,
      unmatched: results.filter((r) => r.status === 'unmatched').length,
      skipped: results.filter((r) => r.status === 'skipped').length,
      errors: results.filter((r) => r.status === 'error').length,
    };

    return res.status(200).json({
      dryRun: Boolean(dryRun),
      summary,
      results,
    });
  } catch (error) {
    const statusCode = error instanceof ApiError ? error.statusCode : 500;
    if (statusCode >= 500) {
      console.error('Admin onboarding import error:', error);
    }
    return res.status(statusCode).json({
      error: statusCode >= 500 ? 'Unable to import onboarding responses right now.' : error.message,
    });
  }
}
