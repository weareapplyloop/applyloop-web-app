# ApplyLoop developer handoff

[Home](../README.md) · [Role guide](USER_GUIDE.md) · [Workflow reference](WORKFLOWS.md) · [Verification](#verification)

## Local setup and accounts

Start with the [local setup instructions](../README.md#run-locally) and [practice account list](USER_GUIDE.md#accounts-and-workspaces). The [seed](../scripts/seed-local.mjs) links a Standard client to an applicant and a supervisor. It creates no application history, source resume, linker or prompt engineer account. Use synthetic records. Keep hosted credentials out of local verification.

For an existing project, inspect the local migration list with `supabase migration list --local`. If migrations are missing, review the SQL and use `supabase migration up --local` on the intended development stack. A reset deletes the local database. Reserve `supabase db reset --local` for disposable data.

## Request flow

The browser uses [Supabase Auth](../src/shared/context/AuthContext.js) and the profile's [role home](../src/shared/config/roles.js). Signed-in API requests carry a bearer token. Server handlers check the session, active profile and route permissions. Submission handlers also check client ownership or the [current staff assignment](../src/lib/auth/requireSubmissionScope.js) where applicable. Apply the same checks when adding routes.

| To trace | Start at | Follow into |
| --- | --- | --- |
| Client job request | [Client job links](../src/pages/job-links.js) | [Request handler](../src/pages/api/client/job-requests.js) and [duplicate checks](../src/lib/jobs/jobLinkDeduplication.js) |
| Workshop submission | [Applicant portal](../src/features/applicant/ApplicantPortal.js) | [Applications API](../src/pages/api/applications/index.js), `record_submission`, then [archiving](../src/lib/integrations/googleWorkspaceSync.js) |
| Missing evidence | [Proof modal](../src/shared/components/ApplicationProofModal.js) | [Proof handler](../src/pages/api/applications/%5Bid%5D/proof.js) and [triage](../src/lib/audits/autoTriageApplication.js) |
| Staff and client approvals | [Chief review](../src/pages/api/chief-applicant/review.js) and [client approval](../src/pages/api/client/applications/%5Bid%5D/approve.js) | [Shared review helper](../src/lib/applications/reviewSubmission.js) and `review_submission` |
| History and tracker | [Dashboard](../src/pages/dashboard.js) and [shared tracker](../src/shared/components/UnifiedApplicationsTracker.js) | `GET /api/applications?view=dashboard` or `?view=tracker`. Fetch an individual staff record with `?detailId=<id>`. |
| Audit decision | [Queue](../src/pages/api/audits/index.js) | [Action handler](../src/pages/api/audits/%5Bid%5D/action.js) and audit event history |
| Payroll | [Owner payroll handler](../src/pages/api/admin/payroll.js) | [Staff reporting functions](../supabase/migrations/202612310005_staff_reporting.sql) |

Read [API handlers](../src/pages/api) and the latest [migrations](../supabase/migrations) together. Later migrations replace some earlier function definitions. The [API contract draft](API_CONTRACT.md) is a historical design document.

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

For Google Forms imports, configure `ONBOARDING_IMPORT_SECRET` on the server. Send the matching value in the `x-applyloop-webhook-secret` header to [`POST /api/integrations/google-forms/onboarding`](../src/pages/api/integrations/google-forms/onboarding.js). Keep it out of URLs and client bundles.

For AI-assisted work, check the active provider, model, endpoint and credentials in **Models & APIs**. See the [provider configuration](../src/lib/ai/llmClient.js) for provider-specific environment keys. The Hugging Face integration uses `HF_TOKEN` and an optional `HF_MODEL`. Test with a synthetic resume and posting before using client material. The first handoff exercise and automated checks require no external model calls.

## Verification

Run the commands in the README before release. The database suite requires a non-root account with the PostgreSQL server tools available through `pg_config`. It uses synthetic Auth and Storage schemas and exercises workflows under the service role. Run `npm run test:db -- --generate` to regenerate the public row definitions after a schema change. Review the generated diff and rerun `npm run check:fields`. This type check covers the shared projections in `src/lib/supabase/fields.js`.

### Browser checks

Use a clean checkout with dependencies installed, no real credentials and Google Chrome available. The test intercepts Supabase and API requests, then blocks other external traffic. The public URL is compiled into Next.js, so build with these exact values even if another local project uses a different port.

Run in the first terminal from the repository root.

```sh
export NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321
export NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=local-placeholder
npm run build
./node_modules/.bin/next start -H 127.0.0.1 -p 31764
```

In a second terminal, from the same checkout, run the browser suite.

```sh
npm run test:browser
```

The suite exercises client search, outage recovery, mobile navigation, download errors, dialog focus, client approval and auditor reporting. Stop the server with Ctrl+C. Close the first terminal to discard its exported placeholders. Rebuild with the correct environment before using a production build against a real stack.

## Local troubleshooting

| Symptom | How to resolve it |
| --- | --- |
| Missing Supabase environment variables | Check `.env.local` beside `package.json`, confirm both public names and the server key, then restart Next.js. |
| Local stack reports a port conflict | Inspect `supabase status` and `docker ps`. Reuse the intended stack. For an isolated second copy, give it a distinct project ID and ports in its own config. Match the app URL and seed port to that copy. |
| Seed says existing profiles were found | The guard prevents inserting test accounts over an existing workspace. Use its existing login or create a separate empty development stack. |
| Local reset email missing | Open the local mail inbox shown by `supabase status`. Check the reset target against the Auth site URL and redirect settings in [config.toml](../supabase/config.toml). |
| A new column or workflow function is missing | Check the target project and applied migrations. Verify the latest function exists and the API can see it before retrying. |
| `pg_config`, `initdb` or `pg_ctl` missing | Install PostgreSQL server tools for the host. Check `pg_config --bindir` and ensure its directory contains the binaries. Run as a non-root user. |
| Browser test times out on login | Check Chrome, the server port and the public URL used at build time. If it points at another port, rebuild using the browser instructions above. |
| Google tracker retries cannot match a row | Check the application ID in column J on the first sheet. Reconcile older rows before retrying to prevent duplicate entries. |
