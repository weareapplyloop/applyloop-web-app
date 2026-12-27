-- =====================================================
-- CLIENT ONBOARDING RESUME QUESTION
--
-- Client onboarding now contains 18 questions.
-- Question 18 requires the client's current resume.
-- =====================================================

alter table public.client_onboarding_forms
  drop constraint
    client_onboarding_forms_current_question_check;

alter table public.client_onboarding_forms
  add constraint
    client_onboarding_forms_current_question_check
  check (
    current_question
      between 1 and 18
  );
