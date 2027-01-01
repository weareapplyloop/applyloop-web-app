# ApplyLoop developer handoff

## Local setup and accounts

Follow the [README](../README.md) for Node 22 and local configuration. The Supabase CLI starts the local stack and applies migrations on first initialization. For a new migration in an existing development project, run `supabase migration up --local`. Use `supabase db reset --local` only on a disposable project. It deletes the local database and reapplies all migrations.

Run `npm run seed:local` on a fresh local stack with `LOCAL_SUPABASE_SECRET_KEY` set to that stack's service key. The script only contacts the loopback interface, defaults to port 54321 and accepts `LOCAL_SUPABASE_PORT` for a separate test instance. It stops if it finds existing profiles. It generates a shared local password for these synthetic accounts and prints it once. Never use these accounts or this script in a hosted environment.

| Login | What to check |
| --- | --- |
| applicant@example.test | Assigned client, Workshop, proof upload, submission and retry |
| chief_applicant@example.test | Supervised applicant, revision, staff approval and client request |
| user_client@example.test | Quota, document history, decision and support |
| team_auditor@example.test | Queue, sampling, notes and corrections |
| chief_auditor@example.test | Reassignment, escalation, rules and history |
| operations@example.test | Renewal and assignment alerts |
| admin@example.test | Onboarding, assignment targets and ticket replies |
| owner@example.test | Projected subscriptions, support and operational alerts |

The seed links the applicant to a supervisor and assigns a Standard client. Use synthetic job links and a synthetic resume. Keep external service credentials out of local verification.

## Release order

1. Back up the target database and check the migration history against the repository. Test on staging first. Apply any missing migrations from this set of five in filename order before switching the app build.
   - `202612310001_workflow_integrity.sql` separates approval fields and adds transactional review, assignment, support and audit actions.
   - `202612310002_queue_and_history.sql` adds persistent triage, manual sampling, queue and history queries, and client milestones.
   - `202612310003_record_submission.sql` links Workshop completion and quota usage in the same transaction.
   - `202612310004_submission_revisions.sql` validates the reviewed draft, tracks outstanding proof and review rounds, separates handoff from authorship and reopens audits on new flagged evidence.
   - `202612310005_staff_reporting.sql` adds staff tracker search, business-day reporting and transactional manual payout recording.
2. Confirm the API can see the new functions. The browser uses a publishable key. Only server handlers use `SUPABASE_SECRET_KEY`. Do not grant the workflow functions to anonymous or signed-in browser roles.
3. If Google sync is enabled, reserve column J on the first sheet of each tracker for the application ID. Keep columns A through I in order as date, company, role, location, job link, outcome, resume, screenshot and note. Preserve the ID when moving a row. Populate J for previously synced rows after matching them to the correct application. A retry stops if a known synced row cannot be matched. Check a staging spreadsheet before enabling writes.
4. Deploy the app and exercise the checks below. Historical staff reviews begin as pending. Existing employer outcomes remain intact. Approval is optional. Previous events are not reconstructed. Use the auditor history warning to reconcile legacy gaps against reliable records.

Reconcile historical records before relying on payroll or prior approvals. Earlier handoffs could overwrite the original author and earlier payments could carry the wrong period. These migrations cannot infer the missing history, recover an unsaved screenshot or validate documents submitted before the revision checks.

## Workflow checks

- Create a client while an active applicant is available. Check the assignment and subscription target. Repeat with no available applicant and confirm the assignment warning.
- Enter two different jobs, switching clients and drafts. A screenshot or note attached to one must never appear on the other. Use PNG, JPEG or WebP up to 8 MiB. Confirm the image can be removed before submission. Change the job after generating a letter. Verify that the letter disappears and a stale tab cannot submit the previous review.
- Submit once. Check the recorded ID and each archive result. An interrupted upload may take up to three minutes to release its lock. Retry from Workshop or Tracker using that ID. Files that have not reached storage remain in memory only while the Workshop tab stays open. Reattach them from Tracker if needed. The archive must continue to flag missing proof until a successful upload or explicit withdrawal. Check that the quota was counted only once.
- Approve staff review and use **Request client approval** when a client decision is needed. A client can approve or request changes from **Needs your review**. Confirm the decision does not change an interview or offer. Request changes, review the client's message and enter a resolution. The client can see the resolution. Other staff notes stay internal. Request a new client decision and confirm that an earlier tab cannot approve the new round. A review does not resubmit work to an employer. Check the PDF from both the list and details.
- Open the audit dashboard twice. Identical evidence should retain the original sample decision. Missing scores need review and the minimum ATS threshold is 90. Use **Start Random Audit** for an explicit sample. Check each action in the history. Change evidence after a pass and verify that new flagged evidence opens one follow-up. A retry must not create a second follow-up. Team auditors should only see actionable assignments in their queue.
- Hand off a submission to another active applicant assigned to the same client. Check that the new applicant can find the record, the former applicant loses access and the original submitter keeps credit. Search for an older record beyond the first 1,000.
- On mobile, close the navigation with Escape and verify focus returns to its trigger. Simulate a search outage. Last confirmed totals for the same client should remain visible with a warning and a retry action.
- Reply to a ticket and resolve it. Check Watchtower for expired subscriptions and incomplete archives. Check that an unavailable data source produces a warning.

## Service configuration

Billing is manual. The checkout endpoint returns manual renewal instructions. Revenue figures are projections from subscription prices. Collected payments are unavailable. No payment keys are required.

The owner ledger records payments made manually. It never transfers funds. Set `PAYROLL_TIME_ZONE` to the business timezone before recording entries. It defaults to `America/Detroit`. Both selected dates are inclusive. Apply both dates to record a payment. Reports use current rates and include chief applicant bonuses only when the selection is exactly one full calendar month. A partially overlapping payment needs the full period selected for reconciliation. Repeating a payment against a settled balance is rejected.

Google sync is optional. Configure the server with `GOOGLE_SERVICE_ACCOUNT_JSON` or `GOOGLE_SERVICE_ACCOUNT_EMAIL` and `GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY`. Give that account access only to the intended test folder and sheet, then set the client folder and tracker URLs. Without Google credentials, local archiving still runs. If a Drive upload succeeds but saving its link fails, inspect the folder for a duplicate after retry.

Use `ONBOARDING_IMPORT_SECRET` for the optional import webhook. Configure AI models separately in the provider settings. The Hugging Face integration uses `HF_TOKEN` and an optional `HF_MODEL`. External providers are unnecessary for the automated checks.

## Verification

Run the commands in the README before release. The database suite requires a non-root account with the PostgreSQL server tools available through `pg_config`. It uses synthetic Auth and Storage schemas and exercises workflows under the service role. Run `npm run test:db -- --generate` to regenerate the public row definitions after a schema change. Review the generated diff and rerun `npm run check:fields`. This type check covers the shared projections in `src/lib/supabase/fields.js`.

To run the browser test, build with `NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321` and a placeholder `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`. Start that build with `./node_modules/.bin/next start -H 127.0.0.1 -p 31764`. Run `npm run test:browser` from another terminal with Google Chrome installed. The test intercepts Supabase and API calls and blocks other external requests. It verifies dashboard search, download errors, dialog focus, mobile approval, navigation focus, search failure recovery and auditor reporting states.
