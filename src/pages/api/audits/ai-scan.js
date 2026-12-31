import {
  PortalApiError,
  requirePortalProfile,
} from '../../../lib/auth/requirePortalProfile';

const HF_CHAT_URL = 'https://router.huggingface.co/v1/chat/completions';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  try {
    const { profile, supabase } = await requirePortalProfile(req);
    if (!['team_auditor', 'chief_auditor', 'admin'].includes(profile.role)) {
      throw new PortalApiError(403, 'Auditor access is required.');
    }

    const limit = Math.min(20, Math.max(1, Number(req.body?.limit || 5)));

    let query = supabase
      .from('application_audits')
      .select('id, application_id, status, auditor_user_id, applications(id, company, position, job_url, resume_name, tailored_resume_text, status)')
      .in('status', ['pending', 'in_review'])
      .order('created_at', { ascending: false })
      .limit(limit);

    if (profile.role === 'team_auditor') {
      query = query.eq('auditor_user_id', profile.id);
    }

    const { data: audits, error } = await query;
    if (error) {
      throw new PortalApiError(500, 'Unable to load audits for AI scan.');
    }

    const { data: rules } = await supabase
      .from('audit_rules')
      .select('*')
      .eq('id', 'default')
      .maybeSingle();

    const minQuality = Number(rules?.min_quality_score || 85);
    const hfToken = String(process.env.HF_TOKEN || '').trim();
    const results = [];

    for (const audit of audits || []) {
      const app = audit.applications || {};
      const flags = [];
      let score = 96;

      if (!app.job_url || !/^https?:\/\//i.test(app.job_url)) {
        flags.push('Missing or invalid job posting URL');
        score -= 20;
      }
      if (!app.tailored_resume_text && !app.resume_name) {
        flags.push('No tailored resume attached');
        score -= 25;
      } else if (app.tailored_resume_text && app.tailored_resume_text.length < 300) {
        flags.push('Tailored resume text appears unusually short');
        score -= 15;
      }

      let aiSummary =
        flags.length === 0
          ? 'Passed deterministic compliance & completeness checks.'
          : `Flagged ${flags.length} issue(s): ${flags.join('; ')}`;

      if (hfToken && app.tailored_resume_text) {
        try {
          const aiRes = await fetch(HF_CHAT_URL, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${hfToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              model: process.env.HF_MODEL || 'openai/gpt-oss-120b:groq',
              temperature: 0.1,
              max_tokens: 300,
              messages: [
                {
                  role: 'system',
                  content:
                    'You audit job applications for quality. Return JSON: {"score":0-100,"flags":["..."],"summary":"..."}',
                },
                {
                  role: 'user',
                  content: `Company: ${app.company}\nRole: ${app.position}\nResume excerpt:\n${String(app.tailored_resume_text).slice(0, 2500)}`,
                },
              ],
            }),
          });
          if (aiRes.ok) {
            const payload = await aiRes.json().catch(() => ({}));
            const text = String(payload?.choices?.[0]?.message?.content || '');
            const match = text.match(/\{[\s\S]*\}/);
            if (match) {
              const parsed = JSON.parse(match[0]);
              if (Number.isFinite(Number(parsed.score))) {
                score = Math.max(0, Math.min(100, Math.round(Number(parsed.score))));
              }
              if (Array.isArray(parsed.flags)) {
                flags.push(...parsed.flags.map(String));
              }
              if (parsed.summary) {
                aiSummary = String(parsed.summary);
              }
            }
          }
        } catch {
          // Keep deterministic checks if AI endpoint errors
        }
      }

      const uniqueFlags = [...new Set(flags)];
      const passedThreshold = score >= minQuality && uniqueFlags.length === 0;

      await supabase
        .from('application_audits')
        .update({
          ai_scan_score: score,
          ai_scan_summary: { flags: uniqueFlags, summary: aiSummary, scannedAt: new Date().toISOString() },
          updated_at: new Date().toISOString(),
        })
        .eq('id', audit.id);

      results.push({
        auditId: audit.id,
        applicationId: audit.application_id,
        company: app.company || 'Application',
        position: app.position || '',
        score,
        passedThreshold,
        flags: uniqueFlags,
        summary: aiSummary,
      });
    }

    return res.status(200).json({
      scannedCount: results.length,
      flaggedCount: results.filter((r) => !r.passedThreshold).length,
      minQualityThreshold: minQuality,
      results,
    });
  } catch (error) {
    const statusCode = error instanceof PortalApiError ? error.statusCode : 500;
    return res.status(statusCode).json({
      error: statusCode >= 500 ? 'Unable to run AI audit scan.' : error.message,
    });
  }
}
