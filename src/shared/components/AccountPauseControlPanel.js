import { useCallback, useEffect, useState } from 'react';
import { FiPauseCircle, FiPlayCircle, FiRefreshCw, FiSearch, FiShield } from 'react-icons/fi';
import { createClient } from '../../lib/supabase/client';
import { ROLE_LABELS } from '../config/roles';

async function getAccessToken() {
  const supabase = createClient();
  if (!supabase) throw new Error('Supabase connection unavailable.');
  const {
    data: { session },
    error,
  } = await supabase.auth.getSession();
  if (error || !session?.access_token) {
    throw new Error('Your session has expired. Please sign in again.');
  }
  return session.access_token;
}

export default function AccountPauseControlPanel() {
  const [data, setData] = useState(null);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const loadAccounts = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const token = await getAccessToken();
      const res = await fetch('/api/admin/accounts/status', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.error || 'Unable to load accounts.');
      setData(payload);
    } catch (err) {
      setError(err.message || 'Unable to load accounts.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAccounts();
  }, [loadAccounts]);

  const toggleAccount = async (account) => {
    const nextStatus = account.accountStatus === 'active' ? 'paused' : 'active';
    setBusyKey(account.id);
    setNotice('');
    setError('');
    try {
      const token = await getAccessToken();
      const res = await fetch('/api/admin/accounts/status', {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          action: 'set_status',
          userId: account.id,
          status: nextStatus,
        }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.error || 'Unable to update account.');
      setNotice(payload.message || 'Account updated.');
      await loadAccounts();
    } catch (err) {
      setError(err.message || 'Unable to update account.');
    } finally {
      setBusyKey('');
    }
  };

  const runBulkAction = async (action) => {
    const scopeText =
      roleFilter === 'all' ? 'ALL non-Owner accounts' : `all ${ROLE_LABELS[roleFilter] || roleFilter} accounts`;
    const confirmed = window.confirm(
      action === 'pause_all'
        ? `Are you sure you want to PAUSE ${scopeText}? Paused users will be blocked from signing in until reactivated.`
        : `Reactivate ${scopeText}?`
    );
    if (!confirmed) return;

    setBusyKey(action);
    setNotice('');
    setError('');
    try {
      const token = await getAccessToken();
      const res = await fetch('/api/admin/accounts/status', {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ action, roleFilter }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.error || 'Bulk action failed.');
      setNotice(payload.message || 'Bulk update complete.');
      await loadAccounts();
    } catch (err) {
      setError(err.message || 'Bulk action failed.');
    } finally {
      setBusyKey('');
    }
  };

  const accounts = (data?.accounts || []).filter((acc) => {
    if (roleFilter !== 'all' && acc.role !== roleFilter) return false;
    if (!search.trim()) return true;
    return `${acc.fullName} ${acc.email} ${acc.role} ${acc.accountStatus}`
      .toLowerCase()
      .includes(search.toLowerCase());
  });

  const canPauseAll = Boolean(data?.canPauseAll);
  const summary = data?.summary || { total: 0, active: 0, paused: 0 };

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-5">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-700">
            <FiShield className="h-5 w-5" />
          </span>
          <div>
            <h2 className="text-lg font-bold text-slate-950">Account Access &amp; Pause Controls</h2>
            <p className="text-xs text-slate-500">
              Active: <strong>{summary.active}</strong> · Paused: <strong>{summary.paused}</strong> · Total: <strong>{summary.total}</strong>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={loadAccounts}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <FiRefreshCw />
            Refresh
          </button>

          {canPauseAll && (
            <>
              <button
                type="button"
                disabled={busyKey === 'pause_all'}
                onClick={() => runBulkAction('pause_all')}
                className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
              >
                <FiPauseCircle />
                {busyKey === 'pause_all' ? 'Pausing...' : 'Pause All Accounts'}
              </button>
              <button
                type="button"
                disabled={busyKey === 'reactivate_all'}
                onClick={() => runBulkAction('reactivate_all')}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                <FiPlayCircle />
                {busyKey === 'reactivate_all' ? 'Reactivating...' : 'Reactivate All'}
              </button>
            </>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-700">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800">
          {notice}
        </div>
      )}

      <div className="flex flex-col gap-3 sm:flex-row">
        <label className="relative flex-1">
          <FiSearch className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search accounts by name, email, or role..."
            className="w-full rounded-xl border border-slate-300 py-2.5 pl-10 pr-4 text-xs outline-none focus:border-blue-500"
          />
        </label>
        <select
          value={roleFilter}
          onChange={(e) => setRoleFilter(e.target.value)}
          className="min-w-[180px] rounded-xl border border-slate-300 bg-white py-2.5 pl-3.5 pr-9 text-xs font-semibold text-slate-700 outline-none focus:border-blue-500"
        >
          <option value="all">All Roles</option>
          {Object.entries(ROLE_LABELS)
            .filter(([key]) => key !== 'linker')
            .map(([key, label]) => (
              <option key={key} value={key}>{label}</option>
            ))}
        </select>
      </div>

      <div className="overflow-x-auto">
        {loading ? (
          <p className="py-6 text-center text-xs text-slate-500">Loading platform accounts...</p>
        ) : (
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-400">
                <th className="py-3 pr-4">User</th>
                <th className="py-3 pr-4">Role</th>
                <th className="py-3 pr-4">Status</th>
                <th className="py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {accounts.map((acc) => {
                const isPaused = acc.accountStatus !== 'active';
                const canToggle =
                  !acc.isSelf &&
                  (canPauseAll || !['owner', 'admin'].includes(acc.role));
                return (
                  <tr key={acc.id}>
                    <td className="py-3 pr-4">
                      <p className="font-semibold text-slate-900">{acc.fullName}</p>
                      <p className="text-[11px] text-slate-500">{acc.email}</p>
                    </td>
                    <td className="py-3 pr-4 font-medium text-slate-700">
                      {ROLE_LABELS[acc.role] || acc.role}
                    </td>
                    <td className="py-3 pr-4">
                      <span
                        className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                          isPaused
                            ? 'bg-red-50 text-red-700'
                            : 'bg-emerald-50 text-emerald-700'
                        }`}
                      >
                        {isPaused ? 'Paused' : 'Active'}
                      </span>
                    </td>
                    <td className="py-3 text-right">
                      {canToggle ? (
                        <button
                          type="button"
                          disabled={busyKey === acc.id}
                          onClick={() => toggleAccount(acc)}
                          className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                            isPaused
                              ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                              : 'bg-amber-50 text-amber-800 hover:bg-amber-100'
                          } disabled:opacity-50`}
                        >
                          {isPaused ? <FiPlayCircle /> : <FiPauseCircle />}
                          {busyKey === acc.id ? 'Updating...' : isPaused ? 'Reactivate' : 'Pause Account'}
                        </button>
                      ) : (
                        <span className="text-[11px] text-slate-400">
                          {acc.isSelf ? 'Current session' : 'Owner only'}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
              {accounts.length === 0 && (
                <tr>
                  <td colSpan="4" className="py-6 text-center text-slate-400">
                    No accounts match this filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}
