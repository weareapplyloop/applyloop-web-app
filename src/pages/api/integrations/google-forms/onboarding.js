import { timingSafeEqual } from 'node:crypto';
import { createAdminClient } from '../../../../lib/supabase/server';
import { mapExternalOnboardingRow } from '../../../../lib/onboarding/parseExternalOnboarding';
import { getOnboardingQuestionsForAnswers } from '../../../../shared/config/clientOnboardingQuestions';

function verifyWebhookSecret(req) {
  const configured = String(process.env.ONBOARDING_IMPORT_SECRET || '').trim();
  if (!configured) {
    return {
      ok: false,
      status: 503,
      error: 'ONBOARDING_IMPORT_SECRET is not configured on the server.',
    };
  }

  const provided = String(
    req.headers['x-applyloop-webhook-secret'] ||
      req.headers['x-webhook-secret'] ||
      req.query?.secret ||
      ''
  ).trim();

  if (!provided) {
    return { ok: false, status: 401, error: 'Webhook secret is required.' };
  }

  const expectedBuf = Buffer.from(configured);
  const providedBuf = Buffer.from(provided);
  if (
    expectedBuf.length !== providedBuf.length ||
    !timingSafeEqual(expectedBuf, providedBuf)
  ) {
    return { ok: false, status: 401, error: 'Invalid webhook secret.' };
  }

  return { ok: true };
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  const authCheck = verifyWebhookSecret(req);
  if (!authCheck.ok) {
    return res.status(authCheck.status).json({ error: authCheck.error });
  }

  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const rawRow =
      body.responses && typeof body.responses === 'object'
        ? { email: body.email, ...body.responses }
        : body;

    const { email, answers } = mapExternalOnboardingRow(rawRow);
    const targetEmail = String(body.email || email || '').trim().toLowerCase();

    if (!targetEmail) {
      return res.status(400).json({
        error: 'A client email address is required in the Google Form response.',
      });
    }

    const supabase = createAdminClient();
    const { data: profile, error: profileError } = await supabase
      .from('profiles')
      .select('id, email, full_name, role')
      .ilike('email', targetEmail)
      .eq('role', 'user_client')
      .maybeSingle();

    if (profileError) {
      console.error('Google Forms onboarding profile lookup error:', profileError);
      return res.status(500).json({ error: 'Unable to look up client profile.' });
    }

    if (!profile) {
      return res.status(404).json({
        error: `No ApplyLoop client account found for ${targetEmail}.`,
      });
    }

    const { data: client } = await supabase
      .from('clients')
      .select('id, resume_path')
      .eq('user_id', profile.id)
      .maybeSingle();

    const { data: existingForm } = await supabase
      .from('client_onboarding_forms')
      .select('id, answers, status')
      .eq('user_id', profile.id)
      .maybeSingle();

    const mergedAnswers = {
      ...(existingForm?.answers || {}),
      ...answers,
      _importSource: 'google_forms',
      _importedAt: new Date().toISOString(),
    };

    const questions = getOnboardingQuestionsForAnswers(mergedAnswers);
    const now = new Date().toISOString();
    const shouldAutoSubmit =
      Boolean(body.autoSubmit) && Boolean(client?.resume_path);
    const nextStatus =
      existingForm?.status === 'submitted'
        ? 'submitted'
        : shouldAutoSubmit
          ? 'submitted'
          : 'in_progress';

    const { data: savedForm, error: upsertError } = await supabase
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
      )
      .select('id, user_id, status, last_saved_at')
      .single();

    if (upsertError) {
      console.error('Google Forms onboarding upsert error:', upsertError);
      return res.status(500).json({ error: 'Unable to save imported onboarding answers.' });
    }

    // Sync profile & client metadata when available
    const profilePatch = {};
    if (mergedAnswers.fullName) profilePatch.full_name = mergedAnswers.fullName;
    if (mergedAnswers.phone) profilePatch.phone = mergedAnswers.phone;
    if (mergedAnswers.primaryCountry) profilePatch.country = mergedAnswers.primaryCountry;
    if (Object.keys(profilePatch).length > 0) {
      await supabase.from('profiles').update(profilePatch).eq('id', profile.id);
    }

    if (client?.id) {
      const clientPatch = {};
      if (mergedAnswers.linkedinUrl) clientPatch.linkedin_url = mergedAnswers.linkedinUrl;
      if (mergedAnswers.portfolioUrl) clientPatch.portfolio_url = mergedAnswers.portfolioUrl;
      if (Object.keys(clientPatch).length > 0) {
        await supabase.from('clients').update(clientPatch).eq('id', client.id);
      }
    }

    return res.status(200).json({
      message: 'Onboarding answers imported from Google Forms.',
      clientEmail: profile.email,
      status: savedForm.status,
      importedFields: Object.keys(answers),
    });
  } catch (error) {
    console.error('Google Forms onboarding webhook error:', error);
    return res.status(500).json({
      error: 'Unable to import Google Form submission right now.',
    });
  }
}
