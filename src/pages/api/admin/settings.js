import { ApiError, requireAdminOrOwner } from '../../../lib/auth/requireAdmin';
import { resolveActiveLlmConfig } from '../../../lib/ai/llmClient';

export default async function handler(req, res) {
  if (!['GET', 'PATCH'].includes(req.method)) {
    res.setHeader('Allow', 'GET, PATCH');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  try {
    const { profile, supabase } = await requireAdminOrOwner(req);

    if (req.method === 'GET') {
      const [{ data: settingsRow }, { data: profiles }, activeLlm] = await Promise.all([
        supabase.from('platform_settings').select('*').eq('id', 'default').maybeSingle(),
        supabase.from('profiles').select('role, account_status'),
        resolveActiveLlmConfig({ supabase }),
      ]);

      const roleCounts = {};
      (profiles || []).forEach((p) => {
        if (p.account_status === 'active') {
          roleCounts[p.role] = (roleCounts[p.role] || 0) + 1;
        }
      });

      const integrations = [
        {
          name: 'Supabase Database & Auth',
          detail: 'Core PostgreSQL, Storage, and Authentication',
          status:
            process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SECRET_KEY
              ? 'Connected'
              : 'Not Configured',
        },
        {
          name: 'Multi-Provider LLM Engine',
          detail: activeLlm
            ? `Active: ${activeLlm.displayName || activeLlm.providerKey} · ${activeLlm.model} (Workshop, Tailored Resumes, Audits & Prompt Testing)`
            : 'Configure OpenAI, Claude, Gemini, Groq, HF, or OpenRouter in Prompt System / Models & APIs',
          status: activeLlm ? 'Connected' : 'Not Configured',
        },
        {
          name: 'Stripe Payment Gateway',
          detail: 'Client subscription billing (Placeholder until live keys added)',
          status: process.env.STRIPE_SECRET_KEY ? 'Connected' : 'Placeholder',
        },
        {
          name: 'Google Forms / Sheets Onboarding',
          detail: 'External onboarding webhook & CSV/Sheet sync',
          status: process.env.ONBOARDING_IMPORT_SECRET ? 'Connected' : 'CSV Sync Ready',
        },
      ];

      return res.status(200).json({
        canEdit: ['admin', 'owner', 'operations'].includes(profile.role),
        settings: settingsRow || {
          id: 'default',
          company_name: 'ApplyLoop',
          support_email: 'support@applyloop.com',
          default_daily_applicant_target: 10,
          grace_period_days: 3,
          max_concurrent_workshop_profiles: 3,
          maintenance_mode: false,
          stripe_enabled: false,
        },
        roleCounts,
        integrations,
      });
    }

    const body = req.body || {};
    const { data: updated, error } = await supabase
      .from('platform_settings')
      .upsert(
        {
          id: 'default',
          company_name: String(body.company_name || 'ApplyLoop').trim(),
          support_email: String(body.support_email || 'support@applyloop.com').trim(),
          default_daily_applicant_target: Math.max(
            1,
            Number(body.default_daily_applicant_target ?? 10)
          ),
          grace_period_days: Math.max(0, Number(body.grace_period_days ?? 3)),
          max_concurrent_workshop_profiles: Math.min(
            10,
            Math.max(1, Math.round(Number(body.max_concurrent_workshop_profiles ?? 3)))
          ),
          maintenance_mode: Boolean(body.maintenance_mode),
          stripe_enabled: Boolean(body.stripe_enabled),
          updated_by: profile.id,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'id' }
      )
      .select('*')
      .single();

    if (error) throw new ApiError(500, 'Unable to save platform settings.');
    return res.status(200).json({ message: 'Settings saved.', settings: updated });
  } catch (error) {
    const statusCode = error instanceof ApiError ? error.statusCode : 500;
    return res.status(statusCode).json({
      error: statusCode >= 500 ? 'Unable to load or save platform settings.' : error.message,
    });
  }
}
