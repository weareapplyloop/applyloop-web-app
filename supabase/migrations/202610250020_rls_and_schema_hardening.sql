-- P0 Security & Schema Hardening Migration
-- 1. Enable RLS + REVOKE anon access on all 8 exposed tables + ai_llm_providers
-- 2. Fix application_audit_events column drift
-- 3. Add SQL SUM() RPC for exact token budget tracking beyond 1,000 rows

-- ============================================================================
-- Helper role-check function (SECURITY DEFINER to avoid recursive profile scans)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.has_active_role(allowed_roles text[])
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = auth.uid()
      AND account_status = 'active'
      AND role::text = ANY(allowed_roles)
  );
$$;

-- ============================================================================
-- 1. Lock down all 8 exposed tables + ai_llm_providers
-- ============================================================================
REVOKE ALL ON TABLE public.client_complaints FROM anon;
REVOKE ALL ON TABLE public.audit_rules FROM anon;
REVOKE ALL ON TABLE public.payroll_rates FROM anon;
REVOKE ALL ON TABLE public.payroll_payouts FROM anon;
REVOKE ALL ON TABLE public.platform_settings FROM anon;
REVOKE ALL ON TABLE public.chief_applicant_escalations FROM anon;
REVOKE ALL ON TABLE public.client_applicant_messages FROM anon;
REVOKE ALL ON TABLE public.client_change_flags FROM anon;
REVOKE ALL ON TABLE public.ai_llm_providers FROM anon, authenticated;

ALTER TABLE public.client_complaints ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payroll_rates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payroll_payouts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chief_applicant_escalations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_applicant_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_change_flags ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_llm_providers ENABLE ROW LEVEL SECURITY;

-- client_complaints: Auditors, Admin, Operations, Owner
DROP POLICY IF EXISTS "Staff can manage client_complaints" ON public.client_complaints;
CREATE POLICY "Staff can manage client_complaints"
  ON public.client_complaints
  FOR ALL
  TO authenticated
  USING (public.has_active_role(ARRAY['team_auditor','chief_auditor','admin','owner','operations']))
  WITH CHECK (public.has_active_role(ARRAY['team_auditor','chief_auditor','admin','operations']));

-- audit_rules: Auditors/Admin/Owner can read; Chief Auditor/Admin/Owner can edit
DROP POLICY IF EXISTS "Auditors and leadership can read audit_rules" ON public.audit_rules;
CREATE POLICY "Auditors and leadership can read audit_rules"
  ON public.audit_rules
  FOR SELECT
  TO authenticated
  USING (public.has_active_role(ARRAY['team_auditor','chief_auditor','admin','owner','operations']));

DROP POLICY IF EXISTS "Leadership can update audit_rules" ON public.audit_rules;
CREATE POLICY "Leadership can update audit_rules"
  ON public.audit_rules
  FOR ALL
  TO authenticated
  USING (public.has_active_role(ARRAY['chief_auditor','admin','owner']))
  WITH CHECK (public.has_active_role(ARRAY['chief_auditor','admin','owner']));

-- payroll_rates: Owner only
DROP POLICY IF EXISTS "Owner can manage payroll_rates" ON public.payroll_rates;
CREATE POLICY "Owner can manage payroll_rates"
  ON public.payroll_rates
  FOR ALL
  TO authenticated
  USING (public.has_active_role(ARRAY['owner']))
  WITH CHECK (public.has_active_role(ARRAY['owner']));

-- payroll_payouts: Owner full access; staff can view their own payouts
DROP POLICY IF EXISTS "Owner manages payroll_payouts" ON public.payroll_payouts;
CREATE POLICY "Owner manages payroll_payouts"
  ON public.payroll_payouts
  FOR ALL
  TO authenticated
  USING (public.has_active_role(ARRAY['owner']))
  WITH CHECK (public.has_active_role(ARRAY['owner']));

DROP POLICY IF EXISTS "Staff can view own payroll_payouts" ON public.payroll_payouts;
CREATE POLICY "Staff can view own payroll_payouts"
  ON public.payroll_payouts
  FOR SELECT
  TO authenticated
  USING (staff_user_id = auth.uid());

-- platform_settings: Owner/Admin manage; active authenticated users can read non-sensitive flags
DROP POLICY IF EXISTS "Authenticated can read platform_settings" ON public.platform_settings;
CREATE POLICY "Authenticated can read platform_settings"
  ON public.platform_settings
  FOR SELECT
  TO authenticated
  USING (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "Owner can update platform_settings" ON public.platform_settings;
CREATE POLICY "Owner can update platform_settings"
  ON public.platform_settings
  FOR ALL
  TO authenticated
  USING (public.has_active_role(ARRAY['owner','admin']))
  WITH CHECK (public.has_active_role(ARRAY['owner','admin']));

-- chief_applicant_escalations: Internal leadership & staff ONLY (never clients)
DROP POLICY IF EXISTS "Internal staff manage chief_applicant_escalations" ON public.chief_applicant_escalations;
CREATE POLICY "Internal staff manage chief_applicant_escalations"
  ON public.chief_applicant_escalations
  FOR ALL
  TO authenticated
  USING (public.has_active_role(ARRAY['chief_applicant','applicant','team_auditor','chief_auditor','admin','owner','operations']))
  WITH CHECK (public.has_active_role(ARRAY['chief_applicant','team_auditor','chief_auditor','admin','owner','operations']));

-- client_change_flags: Internal staff & auditors ONLY
DROP POLICY IF EXISTS "Internal staff read client_change_flags" ON public.client_change_flags;
CREATE POLICY "Internal staff read client_change_flags"
  ON public.client_change_flags
  FOR ALL
  TO authenticated
  USING (public.has_active_role(ARRAY['applicant','chief_applicant','team_auditor','chief_auditor','admin','owner','operations']))
  WITH CHECK (public.has_active_role(ARRAY['applicant','chief_applicant','team_auditor','chief_auditor','admin','owner','operations']));

-- client_applicant_messages: Owning client, assigned applicant, or oversight roles
DROP POLICY IF EXISTS "Participants and oversight access client_applicant_messages" ON public.client_applicant_messages;
CREATE POLICY "Participants and oversight access client_applicant_messages"
  ON public.client_applicant_messages
  FOR ALL
  TO authenticated
  USING (
    public.has_active_role(ARRAY['chief_applicant','team_auditor','chief_auditor','admin','owner','operations'])
    OR EXISTS (SELECT 1 FROM public.clients c WHERE c.id = client_applicant_messages.client_id AND c.user_id = auth.uid())
    OR EXISTS (SELECT 1 FROM public.applicants a WHERE a.id = client_applicant_messages.applicant_id AND a.user_id = auth.uid())
  )
  WITH CHECK (
    public.has_active_role(ARRAY['chief_applicant','admin','operations'])
    OR EXISTS (SELECT 1 FROM public.clients c WHERE c.id = client_applicant_messages.client_id AND c.user_id = auth.uid())
    OR EXISTS (SELECT 1 FROM public.applicants a WHERE a.id = client_applicant_messages.applicant_id AND a.user_id = auth.uid())
  );

-- ============================================================================
-- 2. Fix application_audit_events column drift
-- ============================================================================
ALTER TABLE public.application_audit_events
  ADD COLUMN IF NOT EXISTS action text,
  ADD COLUMN IF NOT EXISTS notes text,
  ADD COLUMN IF NOT EXISTS metadata jsonb NOT NULL DEFAULT '{}'::jsonb;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'application_audit_events'
      AND column_name = 'application_id'
      AND is_nullable = 'NO'
  ) THEN
    ALTER TABLE public.application_audit_events ALTER COLUMN application_id DROP NOT NULL;
  END IF;
END $$;

-- ============================================================================
-- 3. SQL SUM() RPC for accurate token usage beyond 1,000 rows
-- ============================================================================
CREATE OR REPLACE FUNCTION public.sum_token_usage_for_budget(
  p_scope text,
  p_scope_id text,
  p_since timestamptz
)
RETURNS bigint
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(SUM(total_tokens), 0)::bigint
  FROM public.ai_token_usage_logs
  WHERE created_at >= p_since
    AND (
      p_scope = 'global'
      OR (p_scope = 'role' AND user_role = p_scope_id)
      OR (p_scope = 'user' AND user_id::text = p_scope_id)
      OR (p_scope = 'client' AND client_id::text = p_scope_id)
    );
$$;

CREATE INDEX IF NOT EXISTS ai_token_usage_logs_created_role_user_idx
  ON public.ai_token_usage_logs (created_at DESC, user_role, user_id);
