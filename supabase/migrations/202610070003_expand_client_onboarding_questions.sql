-- =====================================================
-- CLIENT ONBOARDING QUESTION COUNT
--
-- The onboarding flow now contains 17 questions.
-- Expand the persisted current_question range from
-- the original 15-question limit to 17.
-- =====================================================

alter table public.client_onboarding_forms
  drop constraint
    client_onboarding_forms_current_question_check;

alter table public.client_onboarding_forms
  add constraint
    client_onboarding_forms_current_question_check
  check (
    current_question
      between 1 and 17
  );
