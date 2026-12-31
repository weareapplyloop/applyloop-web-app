-- Expand persisted current_question check constraint to accommodate
-- dynamic country-branched onboarding questions (up to 50).

ALTER TABLE public.client_onboarding_forms
  DROP CONSTRAINT IF EXISTS client_onboarding_forms_current_question_check;

ALTER TABLE public.client_onboarding_forms
  ADD CONSTRAINT client_onboarding_forms_current_question_check
  CHECK (current_question BETWEEN 1 AND 50);
