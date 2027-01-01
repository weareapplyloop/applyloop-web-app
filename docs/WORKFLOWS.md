# ApplyLoop workflows

[Home](../README.md) · [How to use each workspace](USER_GUIDE.md) · [Deployment and checks](DEVELOPER_HANDOFF.md)

Use this reference when the same job appears in two places with different labels. Start by identifying **which decision changed**. A submitted job can have an interview scheduled, an outstanding client request and a missing screenshot at the same time.

| Question | Read this field | Who takes the next action? |
| --- | --- | --- |
| Has someone picked up the opportunity? | `client_job_requests.status` | Applicant |
| Is the working copy ready? | `application_drafts.status` and the latest review timestamp | Applicant or chief applicant |
| What has the employer communicated? | `applications.status` | Applicant updates the tracker |
| Has staff reviewed the recorded work? | `applications.staff_review_status` | Chief applicant |
| Is a client decision outstanding? | `applications.client_approval_status` and `review_round` | Client or chief applicant |
| Was the evidence saved? | `applications.sync_status` and `pending_proof_hash` | Current applicant or operations |
| Has quality review finished? | `application_audits.status` for the relevant evidence | Assigned auditor or chief auditor |

## From link to recorded submission

```mermaid
flowchart TD
  Link["Client or linker sends a URL"] --> New["New request"]
  New -->|Start Application| Work["In review"]
  New -->|Eligible withdrawal| Closed["Withdrawn"]
  Work -->|Eligible withdrawal| Closed
  Work --> Draft["Workshop draft"]
  Direct["Applicant sources a job"] --> Draft
  Draft --> Fit["Check fit and generate resume"]
  Fit --> Audit["Audit resume and confirm final review"]
  Audit -->|Job changes| Draft
  Audit --> External["Submit on the employer site"]
  External -->|Submission confirmed| Record["Mark as Applied"]
  Record --> Saved["Application ID and quota update"]
  Saved --> Archive["Archive documents and evidence"]
  Saved --> Review["Track outcome and review work"]
```

| Job request | Client display | Operational meaning |
| --- | --- | --- |
| `new` | Sent | Received and available to start |
| `in_review` | Application In Progress | The request is being worked on |
| `converted` | Employer outcome or Application Recorded | Linked to a recorded application |
| `dismissed` | Closed | Staff closed the opportunity |
| `withdrawn` | Withdrawn | The request is no longer available to start |

A draft can be `active` or `ready_to_apply` before recording. **Mark ready** on a draft is a staff decision. The applicant still completes the Workshop checks. Resume edits invalidate the earlier review. Repeat the analysis and audit for the edited copy before final confirmation. A cancelled draft and a withdrawn request describe different records.

The server checks the reviewed draft against the submitted job and resume. A stale or previously recorded draft is rejected. For a linked request, successful recording converts the request, marks the draft applied and updates quota in the database transaction. An applicant-sourced job can skip the request stage.

**If the response is interrupted**, search the tracker first. Finding the application ID means the team should continue work on that record. If there is no record, verify the employer submission separately before deciding how to proceed.

[Job request handler](../src/pages/api/client/job-requests.js) · [Submission handler](../src/pages/api/applications/index.js) · [Draft and review rules](../supabase/migrations/202612310004_submission_revisions.sql)

## Staff review and client decisions

```mermaid
sequenceDiagram
  participant A as Applicant
  participant S as Chief applicant
  participant L as ApplyLoop
  participant C as Client
  A->>L: Record completed submission
  S->>L: Approve staff review
  opt Client decision requested
    S->>L: Request client approval
    L->>C: Show pending review for this round
    alt Client approves
      C->>L: Approve current round
    else Client requests changes
      C->>L: Send correction note
      L->>S: Require staff review again
      S->>L: Approve with client-visible resolution
      S->>L: Request client approval again
      L->>C: Open a new round
    end
  end
```

| Action | Staff state | Client state | What to verify |
| --- | --- | --- | --- |
| Record a submission | `pending` | `not_required` | Employer outcome is tracked separately. |
| Approve staff review | `approved` | Unchanged | Client review is optional. |
| Request client approval | `approved` | `pending` | The review round increments. |
| Client requests changes | `changes_requested` | `changes_requested` | Staff can read the specific request. |
| Staff approves with a resolution | `approved` | `changes_requested` | The client can read the resolution. The chief must explicitly request another decision. |
| Client approves a pending round | `approved` | `approved` | The approval time belongs to this round. |
| Staff requests revision after a pending or approved decision | `changes_requested` | `not_required` | Prior approval is cleared. Reapprove staff work before opening a new round. |

**Example.** Round 1 concerns the title “Developer.” The client asks whether the posting was for “Senior Developer.” The chief checks the submitted document, records a response and requests round 2. A decision from a tab still showing round 1 is rejected. The employer outcome remains **Interview Scheduled** throughout if that was the recorded outcome.

Use internal staff feedback for investigation notes. The response used to resolve a client change request is shared with the client. A review round does not send documents to the employer.

[Chief review](../src/pages/api/chief-applicant/review.js) · [Client decision](../src/pages/api/client/applications/%5Bid%5D/approve.js) · [Review helper](../src/lib/applications/reviewSubmission.js)

## Evidence and audits

```mermaid
flowchart TD
  ID["Recorded application"] --> Save["Save documents and proof"]
  Save -->|Success| Done["Confirm archive result"]
  Save -->|Failure| Check{"Screenshot still required?"}
  Check -->|Yes| Image["Reattach image or withdraw pending upload"]
  Check -->|No| Retry["Retry on the same application ID"]
  Image --> Retry
  Retry --> Save
```

### Archive result

| Result | What to do |
| --- | --- |
| `archived_locally` | Check the files saved in ApplyLoop. This can be the expected outcome with Google sync disabled. |
| `synced_google` | Check the individual Drive and tracker results for configured destinations. |
| `sync_error` | Review the message on the recorded application. An interrupted archive can also leave this state. [Recover the upload](USER_GUIDE.md#recover-a-failed-upload). |

A pending screenshot hash means the app expected an upload. The hash cannot recreate the image. Selecting a replacement or explicitly withdrawing the pending upload resolves that expectation. A missing screenshot can still trigger a quality flag.

### Quality review

```mermaid
flowchart TD
  Triage["Evaluate the evidence"] -->|Same version| Same["Reuse the recorded decision"]
  Triage -->|New version| Open{"Unfinished audit exists?"}
  Open -->|Yes| Update["Refresh evidence and flags"]
  Open -->|No| Needs{"Flagged or sampled?"}
  Needs -->|Yes| New["Create an audit and retain previous passes"]
  Needs -->|No| Store["Store decision without a new audit"]
```

- The triage rules check for missing proof, duplicate screenshots, disallowed resume reuse, unavailable scores and scores below the configured ATS threshold. The minimum threshold is 90. Clean submissions can still be sampled.
- A team auditor sees assigned work. A query moves the review to `in_review`, a correction to `revision_requested` and an escalation to `escalated`. The configured escalation rule can require chief approval.
- Passing a review preserves that decision. New evidence that requires another audit can create a follow-up. Repeated evaluation of the same evidence version reuses the decision. An explicit random audit is a separate action.

[Evidence storage](../src/lib/integrations/googleWorkspaceSync.js) · [Triage rules](../src/lib/audits/autoTriageApplication.js) · [Queue](../src/pages/api/audits/index.js) · [Audit events](../supabase/migrations/202612310001_workflow_integrity.sql)

## Payroll and credit

**Handoff example.** Alex records a submission and later hands it to Taylor. Taylor must already be eligible and assigned to the client. A chief applicant must supervise the relevant team members. After the handoff, Taylor handles proof and status updates. Alex retains the original submission credit.

| Field | Meaning after handoff |
| --- | --- |
| `created_by` | Alex, the original submitter |
| `reassigned_to` | Taylor, the new assignee |
| `current_applicant_user_id` | Taylor, or the original submitter when there has been no reassignment |

The owner ledger uses the selected business dates, including the entire end date. The default timezone is `America/Detroit`. The report uses current rates for active staff. Applicant units come from submitted applications, linker units from linker-sourced requests and auditor units from passed audits. A chief applicant bonus requires exactly one full calendar month.

**Worked example with illustrative rates**

| Item | Calculation | Amount |
| --- | --- | --- |
| November 1–30 work | 12 applications × $2.00 | $24.00 |
| Payment recorded for November 1–10 | Fully inside the selected period | $8.00 |
| Payment recorded for October | Outside the selected period | $0.00 deducted |
| November balance | $24.00 − $8.00 | **$16.00** |

Selecting November 5–30 would cut through the November 1–10 payment. The owner sees **Review period** because the app cannot infer the payment split. Select the full period and reconcile the entries. The database rechecks the amount before recording a manual payment and rejects a stale or already settled balance.

Older records may have a different author or period than intended. Reconcile those entries against source records before using the ledger for real payouts.

[Handoff and authorship](../supabase/migrations/202612310004_submission_revisions.sql) · [Ledger calculations](../supabase/migrations/202612310005_staff_reporting.sql) · [Payroll API](../src/pages/api/admin/payroll.js) · [Database workflow tests](../tests/db/workflows.sql)
