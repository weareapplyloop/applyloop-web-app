# ApplyLoop

ApplyLoop helps a job seeker and a team manage a job search together. A **client** shares opportunities and reviews completed work. An **applicant** is the staff member who prepares applications on that client's behalf. Supervisors and auditors can follow the same submission from its first draft through corrections and employer updates.

[How to use ApplyLoop](docs/USER_GUIDE.md) · [Workflow diagrams](docs/WORKFLOWS.md) · [Local setup](#run-locally) · [Developer handoff](docs/DEVELOPER_HANDOFF.md)

## Start here

| I want to… | Open |
| --- | --- |
| Send a job, check progress or ask for a correction | [Client guide](docs/USER_GUIDE.md#client) |
| Prepare a resume, record a submission or recover a failed upload | [Applicant guide](docs/USER_GUIDE.md#applicant) |
| Review work, resolve feedback or reassign a submission | [Chief applicant guide](docs/USER_GUIDE.md#chief-applicant) |
| Check a submission or manage the audit queue | [Audit guide](docs/USER_GUIDE.md#auditors) |
| Onboard a client, manage a plan or reconcile payroll | [Administration and operations](docs/USER_GUIDE.md#administration-and-operations) |
| Source jobs or manage prompts and models | [Linker](docs/USER_GUIDE.md#linker) · [Prompt engineer](docs/USER_GUIDE.md#prompt-engineer) |
| Try both sides of a handoff without external services | [First walkthrough](#try-a-client-to-applicant-handoff) |
| Trace a status change or investigate a failure | [Workflow reference](docs/WORKFLOWS.md) · [Troubleshooting](docs/USER_GUIDE.md#troubleshooting) |

## How a job moves through ApplyLoop

```mermaid
flowchart TD
  A["Client or linker shares a job"] --> B["Applicant opens Workshop"]
  C["Applicant finds a job"] --> B
  B --> D["Check fit, prepare resume and confirm final review"]
  D --> E["Applicant submits on the employer site"]
  E --> F["Mark as Applied in ApplyLoop"]
  F --> G["Client tracks the employer outcome"]
  F --> H["Staff review and optional client decision"]
  F --> I["Save evidence and check audit flags"]
```

**Mark as Applied** records work already submitted to an employer. It uses one unit of the client's application allowance. If an upload fails after recording, [retry the archive on the existing application](docs/USER_GUIDE.md#recover-a-failed-upload). Client approval and audit results are separate from interview, rejection and offer updates.

**Billing is manual.** Clients can request plan changes through support. The owner ledger records staff payments made separately. Neither action moves money.

## Run locally

If you already have an account, open your team's ApplyLoop sign-in page and use the [role guide](docs/USER_GUIDE.md). The steps below set up an isolated development workspace.

### 1. Install the project

Use Node.js 22, npm, a running Docker engine and the Supabase CLI. Run these commands from the repository root in Bash or Zsh. If you use a different Node version manager, select the version in [`.nvmrc`](.nvmrc) before running npm.

```sh
nvm install 22
nvm use
npm ci
supabase start
supabase status
```

The first start downloads containers and applies the [database migrations](supabase/migrations). The default local API uses port 54321 and Studio uses 54323. For an existing local project, check its migration history before [applying pending changes](docs/DEVELOPER_HANDOFF.md#release-order).

### 2. Configure the app

Create `.env.local` in the repository root, beside `package.json`. Use the **local** values from `supabase status`. Keep any existing configuration for other environments separate.

```dotenv
NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=
SUPABASE_SECRET_KEY=
```

| Variable | Value from local Supabase | Used by |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | API URL | Browser and server |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Publishable key or legacy anon key | Browser |
| `SUPABASE_SECRET_KEY` | Secret key or legacy service role key | Server only |

Keep the secret out of browser variables, commits, logs and screenshots. Restart Next.js after editing the file. The [service configuration guide](docs/DEVELOPER_HANDOFF.md#service-configuration) covers AI, Google, imports and payroll.

### 3. Create practice accounts and start Next.js

Run the seed **once on an empty local project**. It creates eight synthetic accounts, assigns a client to an applicant and links the applicant to a supervisor. It prints a generated password shared by these practice accounts. Save it privately. Skip the seed when returning to an existing workspace.

```sh
node --env-file=.env.local -e 'process.env.LOCAL_SUPABASE_SECRET_KEY = process.env.SUPABASE_SECRET_KEY; import("./scripts/seed-local.mjs")'
npm run dev
```

The command passes the local secret to the [seed script](scripts/seed-local.mjs) for that process only. The equivalent npm command is `npm run seed:local` with `LOCAL_SUPABASE_SECRET_KEY` already exported. The seed connects to loopback on port 54321. If you changed the local API port, set `LOCAL_SUPABASE_PORT` to match before seeding.

Open [local sign-in](http://127.0.0.1:3000/auth/login). The app routes each account to its workspace. Public signup redirects to sign-in. See [all roles and local logins](docs/USER_GUIDE.md#accounts-and-workspaces).

### Try a client-to-applicant handoff

This exercise needs no AI key, uploaded resume, Google account or real employer. Use separate browser profiles or sign out between roles.

1. Sign in as `user_client@example.test`. Go to **Job Links → Send Job Links**. Paste `https://example.test/jobs/engineer-101` and choose **Send 1 Link**. Look for **Sent**.
2. Sign in as `applicant@example.test`. Open **Job Links → Active** and choose **Start Application** on the same card. Workshop should select the client and fill in the link.
3. Refresh **Job Links** in the client session. The request should show **Application In Progress**. The client's application allowance is unchanged.

Stop here for a local demonstration. The URL is fictional. To repeat the exercise, use a different path such as `/jobs/engineer-102`. [Continue through Workshop](docs/USER_GUIDE.md#applicant) with a source resume and a configured model provider.

![Applicant Workshop after opening a client request, with the client selected and step one highlighted](docs/images/workshop.png)

To end a development session, stop Next.js with Ctrl+C. Run `supabase stop` if you also want to stop this local stack. On the next session use `supabase start` and `npm run dev`.

## Develop and verify

ApplyLoop uses the Next.js Pages Router, React, Tailwind CSS and CSS Modules. Supabase provides Auth, PostgreSQL and Storage.

| Where to look | What lives there |
| --- | --- |
| [Pages](src/pages) · [role navigation](src/shared/config/roles.js) | Entry routes, client screens and workspace menus |
| [Features](src/features) · [shared components](src/shared/components) | Staff portals, Workshop, trackers, modals and forms |
| [API handlers](src/pages/api) · [access checks](src/lib/auth) | Session, role, assignment and request handling |
| [AI](src/lib/ai) · [audits](src/lib/audits) · [integrations](src/lib/integrations) | Document preparation, evidence checks and optional sync |
| [Migrations](supabase/migrations) · [database types](src/lib/supabase/database.d.ts) | Schema, database functions and generated row definitions |
| [Tests](tests) · [CI](.github/workflows/checks.yml) | Node tests, database workflows and Chrome checks |

Run the following from the root. The database suite needs PostgreSQL server tools on the host, including `pg_config`, `initdb` and `pg_ctl`. It runs as a non-root user in a disposable cluster.

```sh
npm run lint
npm test
npm run test:db
npm run check:fields
npm run build
```

For Chrome tests, follow the [isolated browser test instructions](docs/DEVELOPER_HANDOFF.md#verification). For deployment, follow the [release order](docs/DEVELOPER_HANDOFF.md#release-order) and [acceptance checks](docs/DEVELOPER_HANDOFF.md#workflow-checks). A Git push alone does not migrate a hosted database.
