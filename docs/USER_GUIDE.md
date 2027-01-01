# Using ApplyLoop

[Home](../README.md) · [Client](#client) · [Applicant](#applicant) · [Chief applicant](#chief-applicant) · [Auditors](#auditors) · [Operations](#administration-and-operations) · [Troubleshooting](#troubleshooting)

## Accounts and workspaces

Use the sign-in address your team provided. Enter your email and password. ApplyLoop opens the workspace associated with your account. If you need an account, contact the team. If you have forgotten your password, use **Forgot password** and follow the email link.

The routes below are paths on your team's ApplyLoop site. The example addresses work only after [local setup](../README.md#run-locally). All screenshots use synthetic data. The practice accounts share a password printed by the seed command.

| Role | Home | Main responsibility | Practice login |
| --- | --- | --- | --- |
| [Client](#client) | `/dashboard` | Share jobs and review applications | `user_client@example.test` |
| [Applicant](#applicant) | `/applicant` | Prepare and record work for assigned clients | `applicant@example.test` |
| [Chief applicant](#chief-applicant) | `/chief-applicant` | Review work and resolve revisions | `chief_applicant@example.test` |
| [Team auditor](#auditors) | `/team-auditor` | Verify evidence on assigned reviews | `team_auditor@example.test` |
| [Chief auditor](#auditors) | `/chief-auditor` | Route audits and resolve escalations | `chief_auditor@example.test` |
| [Administrator](#administration-and-operations) | `/admin` | Create accounts and maintain client records | `admin@example.test` |
| [Operations](#administration-and-operations) | `/operations` | Investigate service and assignment issues | `operations@example.test` |
| [Owner](#owner) | `/owner` | Manage staffing, projected revenue and payroll | `owner@example.test` |
| [Linker](#linker) | `/linker` | Source jobs for allocated workloads | Separate account required |
| [Prompt engineer](#prompt-engineer) | `/prompt-engineer` | Test prompts and model settings | Separate account required |

When you change roles during training, sign out first or use separate browser profiles. Two tabs in one browser profile can share the same sign-in.

## Client

### Set up your job search

1. Open **Settings**. Check your contact information, work preferences and resume before the team starts applying.
2. Under **Original Resume**, choose **Upload Original** if a file is missing. Use a PDF, DOC or DOCX up to 10 MB. Open the saved file and confirm that it is the right version.
3. Use **Messages** for coordination with your assigned applicant. Use **Help & Support** for access problems, plan changes or unresolved issues. Include the company, role, application reference and what you expected. Never include passwords or provider keys.

### Send an opportunity

1. Open **Job Links → Send Job Links**. Paste up to 20 complete job URLs, separated by spaces or new lines.
2. Add an optional note. For example, “Please confirm this role accepts applicants based in Michigan.” The note applies to the batch. Send separate batches if instructions differ.
3. Check the link count, then select **Send 1 Link** or the corresponding multi-link button. Review the response for accepted, duplicate or invalid links before retrying anything.

![Client entering a practice URL and note in Send Job Links](images/send-job-link.png)

**Sent** means the team has the request. **Application In Progress** means work has begun. You can choose **Withdraw Link** while the request is eligible. Once recorded, use the application details to discuss a correction. Withdrawing a link cannot undo a submission at an employer.

### Check progress and review a submission

Open **Home → Applications**. Search by company or position and select a status filter. The count above the results includes matches on other pages. On mobile, open **View application** or **Review submission** directly from the job card.

<img src="images/mobile-history.png" width="280" alt="Mobile history with company, role, employer status and a review action on each card">

1. For a pending decision, choose **Needs your review → Review documents**. Check the company, position, job details, submitted documents and confirmation evidence available on the record.
2. Select **Review application**. Choose **Approve application** to confirm review, or **Request changes** to describe what needs attention. Select **Send request** to send the note.
3. After the team responds and opens another review, read the response on the latest record before deciding. An older browser tab may refer to a previous round.

![Client asking staff to verify a title mismatch in the request changes dialog](images/request-changes.png)

An employer can invite you to interview while a document review is still pending. The review button changes the client decision only. If you receive an employer update, share it with the applicant so the tracker can be updated.

## Applicant

### Pick the right starting point

- **Client or linker request** — Open **Job Links → Active**. Check the client, URL and instructions. Choose **Start Application** on that card to keep the work linked to the request.
- **Job you found yourself** — Use **Start New Application** or open **Workshop** and select the assigned client.
- **Work already started** — Open **Workshop → Applications in Progress**. Resume the saved draft for that job. Check the client and company each time you switch tabs.

![Applicant job queue showing a client request with Start Application on its card](images/applicant-job-links.png)

### Complete Workshop

| Step | Action | Check before moving on |
| --- | --- | --- |
| 1. Job details | Select the client. Enter company, position, location, posting URL and full job description. | The client has a source resume, active service and available application allowance. |
| 2. Job fit | Select **Check Job Fit**. Compare the result with the posting and the client's preferences. | Resolve factual gaps with the client. A score alone cannot establish eligibility. |
| 3. Tailored resume | Choose **Generate Resume**, then **Preview Resume**. Review employers, dates, qualifications and contact details against the source. | Remove unsupported claims and save edits before auditing. |
| 4. Audit and review | Choose **Audit Resume**. Wait for analysis and the applicant tracking system (ATS) audit to finish. Inspect the final copy and choose **Confirm Final Review**. | If you edit the resume, repeat the affected checks. Changing the job can invalidate documents, including its cover letter. |
| 5. Submit and record | Submit the approved materials on the employer's site. Back in Workshop, attach confirmation evidence when available, then choose **Mark as Applied** once. | Locate the new record in **Workshop Applications Tracker**. Verify the status, documents and archive result. |

![Workshop showing application progress, the selected client and the disabled Mark as Applied button before review](images/workshop.png)

**Before recording**, confirm the employer accepted the submission. If the employer site failed or the outcome is unclear, verify it there first. If ApplyLoop timed out, search the tracker before trying again. These are two separate actions.

**After recording**, update the tracker when the employer responds. Use **Submitted**, **Waiting**, **Interview Scheduled**, **Offer Received** or **Rejected** according to the information received. Keep the submission reference when asking for help.

### Recover a failed upload

1. Keep the Workshop tab open if it still has your image. Find the recorded application by company, role and reference. A saved record has already consumed its quota unit.
2. In Workshop, use **Retry unfinished steps**. If the tab was closed, open the same application's snapshot or proof control in Tracker.
3. If proof is missing, attach the correct PNG, JPEG or WebP image, up to 8 MB. Use **Retry with this image**. If the attachment is already saved and only archiving or sync failed, use **Retry archive and sync**.
4. Reopen the record and check the saved snapshot and archive message. An interrupted attempt may hold a lock for up to three minutes. If it still fails, send the reference and exact message to operations.

Use **Withdraw pending upload** only when the pending image should no longer be attached. Confirming withdrawal preserves any previously saved screenshot. It does not recover the failed image. Never create another submission to retry an attachment.

## Chief applicant

Open **Application Review**. Check the applicant, client and job before choosing an action.

| Situation | Action | Expected result |
| --- | --- | --- |
| A draft is ready | Inspect the resume, then choose **Mark ready** | The draft becomes ready for the applicant to finish. No employer submission is recorded. |
| Work needs correction | Add a specific note and choose **Request Revision** | Staff review returns to changes requested. Verify the correction before approving again. |
| A recorded submission is acceptable | Choose **Approve staff review** | Staff approval is recorded. Use **Request client approval** if the client should decide. |
| The client requested changes | Read the client's request, investigate and enter the resolution. Approve staff review and request client approval again. | The resolution is visible to the client. A fresh round opens for their decision. |
| Another applicant must take over | Verify the recipient is active, supervised and assigned to this client. Select them under **Reassign To Applicant** and choose **Reassign**. | Confirm the record in the recipient's tracker. Original submission credit stays with the submitter. |

Use **Add Feedback** for internal notes. When resolving a client request, include only information suitable for the client. Be precise about what happened outside ApplyLoop. For example, “I verified the employer confirmation lists Senior Developer. The attached confirmation shows that title. No second application was sent.”

If a submitted document actually needs correction at the employer, agree on an external follow-up before claiming it was changed. A new review round records a decision inside ApplyLoop.

## Auditors

**Team auditor** — Open **Audit Queue → Start Audit** for an assigned item. Compare the posting, client fit, submitted resume, proof and flags. Check prior decisions before acting.

| Action | When to use it |
| --- | --- |
| **Pass Audit** | Evidence supports the submission and the review is complete. |
| **Raise Query** | You need clarification. State the question and the evidence you checked. |
| **Request Correction** | There is a specific, actionable issue. Say what needs correction and how to verify it. |
| **Escalate** | A lead must investigate. Include the reason, reference and relevant facts. |

**Chief auditor** — Review escalations and assignment gaps. Use the reassignment control on the review to route work to an active auditor. Check the updated queue and history. Use **Start Random Audit** for a deliberate sample. Reopening the dashboard does not start a new sample.

A previous pass stays in history. If changed evidence triggers new flags, check the follow-up review. The queue and team-wide reporting can cover different groups of records. See [audit flow](WORKFLOWS.md#evidence-and-audits).

## Administration and operations

### Onboard a client

1. Open **Client Management → Add New Client**. Confirm the client's identity and email. Check whether an account already exists before creating another one.
2. Enter the required profile and plan information. Attach a source resume if available. Choose auto-assignment if an available applicant should receive the client.
3. Choose **Create Client Account**. Handle the temporary password privately. Check the returned account details and assignment result separately.
4. Open the client record. Verify the plan, allowance, active status, linked applicant and onboarding progress. If auto-assignment produced a warning, arrange a manual assignment for the existing client.
5. Confirm the applicant sees the client under **My Clients**. Ask the client to verify their profile and resume in **Settings**.

### Monitor daily work

Open **Application Operations** and review Watchtower warnings. Check missing coverage, expiring service, overdue work and incomplete archives. Start with the affected client and application reference. If a data source is unavailable, restore access and refresh before treating an empty result as a clear queue.

For a support ticket, read the thread, respond with the action taken and check the client's outcome before resolving it. Keep internal investigation details out of client replies.

## Owner

- **Subscription & Revenue** shows projections based on plans. Keep a separate record of actual collections. Renewals and plan changes are handled manually.
- **Payroll System** records payments made outside ApplyLoop. Confirm rates and the business timezone. Choose both dates and select **Apply Period**. Review completed units, gross earnings, recorded payments and net due for each staff member.
- If a row says **Review period**, use dates that cover the full overlapping payment and reconcile the history. Monthly chief applicant bonuses appear only for exactly one full calendar month.
- Only after a payment has been made and verified, choose **Mark paid** on the correct row. Check the saved period and remaining balance. Use **Export CSV** for the applied report. See the [ledger example](WORKFLOWS.md#payroll-and-credit).

## Linker

Open **Assigned Applicants** and verify the allocated workload. In **Send Job Link**, select the applicant and client, then enter the company, role, location, job type and URL. Choose **Send to Applicant**. Check **Job Links** for the entry and follow its progress. If there is no eligible client, ask the team to check the allocation before sending.

## Prompt engineer

Use **Prompt Library** to identify the active instructions and **Models & APIs** to check the selected provider. In **Testing**, compare a candidate against the existing configuration using the same synthetic resume and job description. Check accuracy, omitted details, invented qualifications and failure messages. Record the configuration and example used so a teammate can repeat the comparison. Coordinate changes to deployed prompts with the team.

## Troubleshooting

| Symptom | First check | Next action |
| --- | --- | --- |
| Wrong workspace or access denied | Check the signed-in address and whether this is a preview. | Sign out and back in. Ask an administrator to verify the active role and assignment. |
| A job link looks duplicated | Search existing links and application history. Tracking parameters may change while the job stays the same. | Continue the existing request or confirm the posting is genuinely different. |
| **Generate Resume** is disabled | Check the client, source resume, required fields and current job fit. | Complete the missing step. If generation returns an error, ask the team to check model settings. |
| **Mark as Applied** is disabled | Check current audit, final confirmation, allowance, preview mode and attachment errors. | Address the first incomplete Workshop step. Remove or replace an invalid image. |
| Draft or review changed | Another tab may have saved a newer version. | Reopen the latest record and verify it before confirming. |
| Search fails or totals look stale | Look for the last confirmed totals warning. | Use **Retry** or **Try again**. Clear filters once service returns. |
| An application is missing | Check the client, active filters and current assignee. | Search by company on the correct tracker. Ask the chief to verify handoff before recording again. |
| A payment is blocked | Check dates, previous payments and whether the balance changed. | Refresh the applied period and reconcile records before retrying. |

For local startup, credentials and migrations, see [developer troubleshooting](DEVELOPER_HANDOFF.md#local-troubleshooting).
