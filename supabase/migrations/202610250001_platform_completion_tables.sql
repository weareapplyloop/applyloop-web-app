-- Platform completion schema additions:
-- 1. Cover letter text storage on applications & drafts
-- 2. Application audit events (Query / Correction / Escalation / Pass log)
-- 3. Client complaints & audit rules (Team Auditor & Chief Auditor)
-- 4. Payroll rates & payouts (Owner Payroll System)
-- 5. Platform settings (Owner Settings & Permissions)
-- 6. Chief Applicant deadline escalations

ALTER TABLE IF EXISTS public.applications
  ADD COLUMN IF NOT EXISTS cover_letter_text text;

ALTER TABLE IF EXISTS public.application_drafts
  ADD COLUMN IF NOT EXISTS cover_letter_text text;

ALTER TABLE IF EXISTS public.application_audits
  ADD COLUMN IF NOT EXISTS audit_notes text,
  ADD COLUMN IF NOT EXISTS query_message text,
  ADD COLUMN IF NOT EXISTS correction_notes text,
  ADD COLUMN IF NOT EXISTS escalation_reason text,
  ADD COLUMN IF NOT EXISTS ai_scan_score integer,
  ADD COLUMN IF NOT EXISTS ai_scan_summary jsonb,
  ADD COLUMN IF NOT EXISTS assigned_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS public.application_audit_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  audit_id uuid NOT NULL REFERENCES public.application_audits(id) ON DELETE CASCADE,
  actor_user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  action text NOT NULL CHECK (action IN ('created', 'assigned', 'passed', 'query_raised', 'correction_requested', 'escalated', 'ai_scanned')),
  previous_status text,
  new_status text,
  notes text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_application_audit_events_audit_id
  ON public.application_audit_events (audit_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.client_complaints (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id uuid REFERENCES public.clients(id) ON DELETE SET NULL,
  application_id uuid REFERENCES public.applications(id) ON DELETE SET NULL,
  applicant_id uuid REFERENCES public.applicants(id) ON DELETE SET NULL,
  subject text NOT NULL,
  description text NOT NULL,
  severity text NOT NULL DEFAULT 'medium' CHECK (severity IN ('low', 'medium', 'high', 'critical')),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'investigating', 'resolved', 'escalated')),
  assigned_auditor_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  findings text,
  resolution_notes text,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_client_complaints_status
  ON public.client_complaints (status, created_at DESC);

CREATE TABLE IF NOT EXISTS public.audit_rules (
  id text PRIMARY KEY DEFAULT 'default',
  min_ats_score integer NOT NULL DEFAULT 80,
  min_quality_score integer NOT NULL DEFAULT 85,
  max_revisions_before_escalation integer NOT NULL DEFAULT 3,
  random_sample_percent integer NOT NULL DEFAULT 20,
  auto_flag_missing_resume boolean NOT NULL DEFAULT true,
  require_chief_approval_for_escalation boolean NOT NULL DEFAULT true,
  updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.audit_rules (id)
VALUES ('default')
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.payroll_rates (
  id text PRIMARY KEY DEFAULT 'default',
  applicant_per_application_cents integer NOT NULL DEFAULT 200,
  linker_per_verified_link_cents integer NOT NULL DEFAULT 50,
  auditor_per_audit_cents integer NOT NULL DEFAULT 150,
  chief_applicant_monthly_bonus_cents integer NOT NULL DEFAULT 15000,
  currency text NOT NULL DEFAULT 'USD',
  updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.payroll_rates (id)
VALUES ('default')
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.payroll_payouts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  staff_user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  staff_role text NOT NULL,
  period_start date NOT NULL,
  period_end date NOT NULL,
  completed_units integer NOT NULL DEFAULT 0,
  rate_cents integer NOT NULL DEFAULT 0,
  bonus_cents integer NOT NULL DEFAULT 0,
  deduction_cents integer NOT NULL DEFAULT 0,
  total_cents integer NOT NULL DEFAULT 0,
  currency text NOT NULL DEFAULT 'USD',
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'paid')),
  notes text,
  paid_at timestamptz,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_payroll_payouts_period
  ON public.payroll_payouts (period_end DESC, status);

CREATE TABLE IF NOT EXISTS public.platform_settings (
  id text PRIMARY KEY DEFAULT 'default',
  company_name text NOT NULL DEFAULT 'ApplyLoop',
  support_email text NOT NULL DEFAULT 'support@applyloop.com',
  default_daily_applicant_target integer NOT NULL DEFAULT 10,
  grace_period_days integer NOT NULL DEFAULT 3,
  maintenance_mode boolean NOT NULL DEFAULT false,
  stripe_enabled boolean NOT NULL DEFAULT false,
  updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.platform_settings (id)
VALUES ('default')
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.chief_applicant_escalations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  chief_user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  client_id uuid REFERENCES public.clients(id) ON DELETE SET NULL,
  applicant_id uuid REFERENCES public.applicants(id) ON DELETE SET NULL,
  title text NOT NULL,
  description text,
  due_date date,
  severity text NOT NULL DEFAULT 'medium' CHECK (severity IN ('low', 'medium', 'high', 'critical')),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'monitoring', 'resolved', 'escalated_to_owner')),
  resolution_notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_chief_escalations_status
  ON public.chief_applicant_escalations (status, due_date ASC);
