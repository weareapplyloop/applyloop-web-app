import { ApiError, requireAdmin } from '../../../../lib/auth/requireAdmin';

export const config = {
  maxDuration: 60,
};
import { generateTemporaryPassword } from '../../../../lib/auth/generateTemporaryPassword';
import { buildGoogleSheetCsvUrl } from '../../../../lib/onboarding/parseExternalOnboarding';
import { parseClientSheetInput } from '../../../../lib/clients/parseClientSheetRow';
import { formatClientWelcomeMessage } from '../../../../lib/clients/formatWelcomeMessage';
import { inferStateFromAddress } from '../../../../lib/clients/buildCanonicalClientProfile';
import { getClientPlan } from '../../../../shared/config/clientPlans';

async function loadApplicantsByLoad(supabase) {
  const [{ data: applicants }, { data: assignments }] = await Promise.all([
    supabase
      .from('applicants')
      .select('id, user_id, status, availability_status')
      .eq('status', 'active'),
    supabase
      .from('client_applicant_assignments')
      .select('applicant_id'),
  ]);

  if (!applicants?.length) return [];

  const userIds = applicants.map((a) => a.user_id).filter(Boolean);
  const { data: profiles } =
    userIds.length > 0
      ? await supabase.from('profiles').select('id, full_name').in('id', userIds)
      : { data: [] };
  const nameMap = new Map((profiles || []).map((p) => [p.id, p.full_name || 'Applicant']));

  const loadMap = new Map();
  (assignments || []).forEach((row) => {
    loadMap.set(row.applicant_id, (loadMap.get(row.applicant_id) || 0) + 1);
  });

  return applicants
    .map((a) => ({
      id: a.id,
      userId: a.user_id,
      name: nameMap.get(a.user_id) || 'Applicant',
      available: a.availability_status !== 'unavailable',
      load: loadMap.get(a.id) || 0,
    }))
    .sort((a, b) => Number(b.available) - Number(a.available) || a.load - b.load);
}

function pickLightestApplicant(pool) {
  if (!pool.length) return null;
  pool.sort((a, b) => Number(b.available) - Number(a.available) || a.load - b.load);
  return pool[0];
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  try {
    const { profile: adminProfile, supabase } = await requireAdmin(req);
    const {
      mode = 'paste',
      sheetUrl = '',
      rawText = '',
      dryRun = false,
      autoAssignApplicant = true,
      loginUrl = '',
    } = req.body || {};

    let sourceText = String(rawText || '');

    if (mode === 'sheet_url') {
      const exportUrl = buildGoogleSheetCsvUrl(sheetUrl);
      if (!exportUrl) {
        throw new ApiError(
          400,
          'Enter a valid Google Sheets URL (e.g., https://docs.google.com/spreadsheets/d/...).'
        );
      }

      const sheetRes = await fetch(exportUrl, {
        headers: { Accept: 'text/csv,text/plain,*/*' },
      });

      if (!sheetRes.ok) {
        throw new ApiError(
          400,
          'Unable to fetch the Google Sheet. Share it with "Anyone with the link can view" or download/upload as CSV.'
        );
      }

      const fetched = await sheetRes.text();
      if (fetched.trim().startsWith('<!DOCTYPE html') || fetched.trim().startsWith('<html')) {
        throw new ApiError(
          400,
          'Google returned a login page instead of CSV. Share the sheet as "Anyone with the link can view" or upload a CSV file.'
        );
      }
      sourceText = fetched;
    }

    const parsedRows = parseClientSheetInput(sourceText).slice(0, 250);
    if (parsedRows.length === 0) {
      throw new ApiError(
        400,
        'No valid client rows with email addresses were detected. Paste one or more rows or upload a CSV/TSV file.'
      );
    }

    const [{ data: existingProfiles }, { data: existingClients }, applicantPool] =
      await Promise.all([
        supabase.from('profiles').select('id, email, full_name, role'),
        supabase.from('clients').select('id, user_id, plan, status'),
        autoAssignApplicant ? loadApplicantsByLoad(supabase) : Promise.resolve([]),
      ]);

    const profileByEmail = new Map(
      (existingProfiles || []).map((p) => [String(p.email || '').toLowerCase(), p])
    );
    const clientByUserId = new Map((existingClients || []).map((c) => [c.user_id, c]));

    const seenInBatch = new Set();
    const results = [];
    const now = new Date().toISOString();

    for (const row of parsedRows) {
      const email = String(row.email || '').trim().toLowerCase();
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        results.push({
          email: email || '(missing)',
          fullName: row.fullName || 'Unknown',
          action: 'skipped',
          reason: 'Invalid or missing email address',
        });
        continue;
      }

      if (seenInBatch.has(email)) {
        results.push({
          email,
          fullName: row.fullName || email,
          action: 'skipped',
          reason: 'Duplicate email in same sheet batch',
        });
        continue;
      }
      seenInBatch.add(email);

      const existingProfile = profileByEmail.get(email);
      const selectedPlan = getClientPlan(row.plan) || getClientPlan('standard');

      // Existing account: refresh profile, artifacts, and preferences without recreating or resetting password
      if (existingProfile) {
        if (existingProfile.role !== 'user_client') {
          results.push({
            email,
            fullName: existingProfile.full_name || row.fullName,
            action: 'skipped',
            reason: `Email belongs to a staff account (${existingProfile.role})`,
          });
          continue;
        }

        if (dryRun) {
          results.push({
            email,
            fullName: row.fullName || existingProfile.full_name,
            plan: selectedPlan.label,
            action: 'will_refresh',
            hasArtifacts: Boolean(row.mainFolderUrl || row.resumeFolderUrl || row.trackingSheetUrl),
          });
          continue;
        }

        const profilePatch = {};
        if (row.fullName) profilePatch.full_name = row.fullName;
        if (row.phone) profilePatch.phone = row.phone;
        if (row.onboardingAnswers?.primaryCountry) {
          profilePatch.country = row.onboardingAnswers.primaryCountry;
        }
        if (Object.keys(profilePatch).length > 0) {
          await supabase.from('profiles').update(profilePatch).eq('id', existingProfile.id);
        }

        const existingClient = clientByUserId.get(existingProfile.id);
        if (existingClient) {
          const clientPatch = { updated_at: now };
          if (row.gender) clientPatch.gender = row.gender;
          if (row.portfolioUrl) clientPatch.portfolio_url = row.portfolioUrl;
          if (row.linkedinUrl) clientPatch.linkedin_url = row.linkedinUrl;
          if (row.mainFolderUrl) clientPatch.main_folder_url = row.mainFolderUrl;
          if (row.resumeFolderUrl) clientPatch.resume_folder_url = row.resumeFolderUrl;
          if (row.trackingSheetUrl) clientPatch.tracking_sheet_url = row.trackingSheetUrl;
          if (row.notes) clientPatch.notes = row.notes;
          if (row.onboardingAnswers?.currentLocation) {
            clientPatch.address = row.onboardingAnswers.currentLocation;
            const inferredState = inferStateFromAddress(row.onboardingAnswers.currentLocation);
            if (inferredState) clientPatch.state_province = inferredState;
          }
          if (row.onboardingAnswers?.usEeoDisability) {
            clientPatch.disability = row.onboardingAnswers.usEeoDisability;
          }
          if (row.onboardingAnswers?.usEeoVeteran) {
            clientPatch.veteran = row.onboardingAnswers.usEeoVeteran;
          }

          await supabase.from('clients').update(clientPatch).eq('id', existingClient.id);
        }

        // Merge incoming sheet answers with existing answers so prior client updates are never wiped out
        const { data: existingOnboarding } = await supabase
          .from('client_onboarding_forms')
          .select('answers')
          .eq('user_id', existingProfile.id)
          .maybeSingle();

        const priorAnswers =
          existingOnboarding?.answers && typeof existingOnboarding.answers === 'object'
            ? existingOnboarding.answers
            : {};

        await supabase.from('client_onboarding_forms').upsert(
          {
            user_id: existingProfile.id,
            answers: {
              ...priorAnswers,
              ...(row.onboardingAnswers || {}),
              _importSource: 'google_sheets_sync',
              _importedAt: now,
            },
            current_question: 1,
            status: 'submitted',
            started_at: now,
            last_saved_at: now,
            submitted_at: now,
          },
          { onConflict: 'user_id' }
        );

        results.push({
          email,
          fullName: row.fullName || existingProfile.full_name,
          plan: selectedPlan.label,
          action: 'refreshed',
          hasArtifacts: Boolean(row.mainFolderUrl || row.resumeFolderUrl || row.trackingSheetUrl),
        });
        continue;
      }

      // New client: onboard!
      if (dryRun) {
        const nextApplicant = autoAssignApplicant ? pickLightestApplicant(applicantPool) : null;
        results.push({
          email,
          fullName: row.fullName || email.split('@')[0],
          plan: selectedPlan.label,
          action: 'will_onboard',
          assignedApplicantName: nextApplicant?.name || '',
          hasArtifacts: Boolean(row.mainFolderUrl || row.resumeFolderUrl || row.trackingSheetUrl),
        });
        continue;
      }

      const fullName = row.fullName || email.split('@')[0];
      const temporaryPassword = generateTemporaryPassword();

      const { data: authData, error: authErr } = await supabase.auth.admin.createUser({
        email,
        password: temporaryPassword,
        email_confirm: true,
        user_metadata: { full_name: fullName, role: 'user_client' },
      });

      if (authErr || !authData?.user) {
        results.push({
          email,
          fullName,
          action: 'error',
          reason: authErr?.message || 'Unable to create auth account',
        });
        continue;
      }

      const userId = authData.user.id;

      const { error: profErr } = await supabase.from('profiles').insert({
        id: userId,
        email,
        full_name: fullName,
        phone: row.phone || null,
        country: row.onboardingAnswers?.primaryCountry || null,
        role: 'user_client',
        account_status: 'active',
      });

      if (profErr) {
        await supabase.auth.admin.deleteUser(userId);
        results.push({
          email,
          fullName,
          action: 'error',
          reason: 'Unable to create profile record',
        });
        continue;
      }

      const { data: createdClient, error: clientErr } = await supabase
        .from('clients')
        .insert({
          user_id: userId,
          plan: selectedPlan.value,
          application_limit: selectedPlan.applicationLimit,
          applications_completed: 0,
          interviews: 0,
          gender: row.gender || null,
          portfolio_url: row.portfolioUrl || null,
          linkedin_url: row.linkedinUrl || null,
          main_folder_url: row.mainFolderUrl || null,
          resume_folder_url: row.resumeFolderUrl || null,
          tracking_sheet_url: row.trackingSheetUrl || null,
          address: row.onboardingAnswers?.currentLocation || null,
          state_province:
            row.onboardingAnswers?.state ||
            inferStateFromAddress(row.onboardingAnswers?.currentLocation) ||
            null,
          disability: row.onboardingAnswers?.usEeoDisability || null,
          veteran: row.onboardingAnswers?.usEeoVeteran || null,
          notes: row.notes || null,
          status: 'active',
          priority: 'high',
          created_by: adminProfile.id,
        })
        .select('id')
        .single();

      if (clientErr || !createdClient) {
        await supabase.auth.admin.deleteUser(userId);
        results.push({
          email,
          fullName,
          action: 'error',
          reason: 'Unable to create client record',
        });
        continue;
      }

      await supabase.from('client_onboarding_forms').upsert(
        {
          user_id: userId,
          answers: {
            ...(row.onboardingAnswers || {}),
            _importSource: 'google_sheets_sync',
            _importedAt: now,
          },
          current_question: 1,
          status: 'submitted',
          started_at: now,
          last_saved_at: now,
          submitted_at: now,
        },
        { onConflict: 'user_id' }
      );

      let assignedApplicantName = '';
      if (autoAssignApplicant && applicantPool.length > 0) {
        const chosen = pickLightestApplicant(applicantPool);
        if (chosen) {
          const { error: assignErr } = await supabase
            .from('client_applicant_assignments')
            .upsert(
              {
                client_id: createdClient.id,
                applicant_id: chosen.id,
                target_applications: Math.min(selectedPlan.applicationLimit, 100),
              },
              { onConflict: 'client_id,applicant_id' }
            );
          if (!assignErr) {
            chosen.load += 1;
            assignedApplicantName = chosen.name;
          }
        }
      }

      const welcomeMessage = formatClientWelcomeMessage({
        fullName,
        email,
        temporaryPassword,
        loginUrl,
        mainFolderUrl: row.mainFolderUrl || '',
        resumeFolderUrl: row.resumeFolderUrl || '',
        trackingSheetUrl: row.trackingSheetUrl || '',
      });

      results.push({
        email,
        fullName,
        plan: selectedPlan.label,
        action: 'onboarded',
        assignedApplicantName,
        credentials: {
          email,
          temporaryPassword,
          welcomeMessage,
        },
      });
    }

    const summary = {
      totalRows: results.length,
      onboarded: results.filter((r) => ['onboarded', 'will_onboard'].includes(r.action)).length,
      refreshed: results.filter((r) => ['refreshed', 'will_refresh'].includes(r.action)).length,
      skipped: results.filter((r) => r.action === 'skipped').length,
      errors: results.filter((r) => r.action === 'error').length,
    };

    return res.status(200).json({
      dryRun: Boolean(dryRun),
      summary,
      results,
    });
  } catch (error) {
    const statusCode = error instanceof ApiError ? error.statusCode : 500;
    if (statusCode >= 500) {
      console.error('Google Sheet client sync error:', error);
    }
    return res.status(statusCode).json({
      error: statusCode >= 500 ? 'Unable to sync Google Sheet right now.' : error.message,
    });
  }
}
