import Head from 'next/head';
import Link from 'next/link';
import { FiCreditCard, FiLock } from 'react-icons/fi';
import DashboardLayout from '../shared/components/DashboardLayout';

export default function BillingV2Placeholder() {
  return (
    <DashboardLayout showSearch={false}>
      <Head>
        <title>Billing &amp; Subscription (Coming in v2) | ApplyLoop</title>
      </Head>
      <div className="mx-auto max-w-2xl py-16 text-center">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-100 text-slate-400">
          <FiCreditCard className="h-7 w-7" />
        </div>
        <span className="mt-5 inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 text-xs font-bold uppercase tracking-wider text-slate-500">
          <FiLock className="h-3.5 w-3.5" />
          Scoped for v2
        </span>
        <h1 className="mt-4 text-2xl font-bold text-slate-900">Billing &amp; Subscription is Coming in v2</h1>
        <p className="mt-2 text-sm leading-6 text-slate-500">
          In-app Stripe billing and self-service plan management are scheduled for ApplyLoop v2. Your current subscription is managed directly by the ApplyLoop team.
        </p>
        <Link
          href="/dashboard"
          className="mt-7 inline-flex items-center justify-center rounded-xl bg-[#1E50C3] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#1946AD]"
        >
          Return to Dashboard
        </Link>
      </div>
    </DashboardLayout>
  );
}
