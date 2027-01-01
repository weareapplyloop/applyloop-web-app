# ApplyLoop

ApplyLoop is a role-based job application workspace built with Next.js and Supabase. Applicants prepare submissions, chiefs review work, clients track outcomes and auditors review quality. Billing is manual.

## Run locally

Use Node 22, npm, Docker and the Supabase CLI. Start in a new local Supabase workspace. Keep test data separate from hosted projects.

```sh
nvm use
npm ci
supabase start
supabase status
```

Create `.env.local` with the following names and the corresponding **local** values printed by Supabase. Use the API URL, publishable or anon key, and secret or service role key respectively. Keep the secret server-side.

```dotenv
NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=
SUPABASE_SECRET_KEY=
```

For an empty local database, export the local secret key as `LOCAL_SUPABASE_SECRET_KEY` in the current shell. Run `npm run seed:local` once, then `npm run dev`. Visit [local sign-in](http://localhost:3000/auth/login) and use the generated test accounts. See the [developer handoff](docs/DEVELOPER_HANDOFF.md) for migration order, service settings, test flows and deployment checks.

## Verify changes

```sh
npm run lint
npm test
npm run test:db
npm run check:fields
npm run build
```

The database suite uses the PostgreSQL command-line tools including `initdb` and `pg_ctl`. It creates and removes its own temporary cluster. The [CI workflow](.github/workflows/checks.yml) also exercises the production build in Chrome with mock data.
