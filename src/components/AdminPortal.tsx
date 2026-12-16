import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Database,
  FileText,
  HardDrive,
  Lock,
  LogOut,
  RefreshCw,
  Shield,
  ShieldCheck,
  Trash2,
  AlertTriangle,
} from 'lucide-react';
import { formatBytes } from '../lib/workspaceApi';

interface AdminStatusResponse {
  adminName: string;
  configured: boolean;
  needsSetup: boolean;
  source?: string;
}

interface AdminDocumentRecord {
  id: string;
  name: string;
  page_count: number;
  size_bytes: number;
  status: string;
  updated_at: string;
}

interface AdminJobRecord {
  id: string;
  tool: string;
  status: string;
  created_at: string;
  input_metadata?: Record<string, unknown>;
  output_metadata?: Record<string, unknown>;
}

interface AdminOverviewResponse {
  adminName: string;
  uptimeSeconds: number;
  storageMode: string;
  supabaseConfigured: boolean;
  neonConfigured: boolean;
  totals: {
    documents: number;
    jobs: number;
    totalBytes: number;
  };
  documents: AdminDocumentRecord[];
  jobs: AdminJobRecord[];
}

interface AdminPortalProps {
  onDocumentsChanged?: () => void;
}

function formatUptime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${rem}s`;
  return `${rem}s`;
}

export function AdminPortal({ onDocumentsChanged }: AdminPortalProps) {
  // Keep the signed admin session token strictly in React memory (never localStorage/sessionStorage).
  const [token, setToken] = useState<string | null>(null);
  const [statusLoading, setStatusLoading] = useState(true);
  const [adminStatus, setAdminStatus] = useState<AdminStatusResponse>({
    adminName: 'Ninja',
    configured: false,
    needsSetup: true,
  });

  // Auth form fields
  const [email, setEmail] = useState('ninja94650@gmail.com');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authBusy, setAuthBusy] = useState(false);

  // Overview state
  const [overview, setOverview] = useState<AdminOverviewResponse | null>(null);
  const [overviewLoading, setOverviewLoading] = useState(false);
  const [overviewError, setOverviewError] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmClearJobs, setConfirmClearJobs] = useState(false);
  const [busyActionId, setBusyActionId] = useState<string | null>(null);

  const loadStatus = useCallback(async () => {
    setStatusLoading(true);
    try {
      const res = await fetch('/api/admin/status');
      if (!res.ok) {
        throw new Error('Unable to reach admin service.');
      }
      const data = (await res.json()) as AdminStatusResponse;
      setAdminStatus(data);
    } catch {
      setAuthError('Admin service is currently unavailable. Please try again in a moment.');
    } finally {
      setStatusLoading(false);
    }
  }, []);

  const loadOverview = useCallback(async (sessionToken: string) => {
    setOverviewLoading(true);
    setOverviewError(null);
    try {
      const res = await fetch('/api/admin/overview', {
        headers: {
          Authorization: `Bearer ${sessionToken}`,
        },
      });
      if (res.status === 401 || res.status === 403) {
        setToken(null);
        setOverview(null);
        setAuthError('Your admin session expired. Please sign in again.');
        return;
      }
      if (!res.ok) {
        throw new Error('Failed to load overview.');
      }
      const data = (await res.json()) as AdminOverviewResponse;
      setOverview(data);
    } catch {
      setOverviewError('Could not fetch workspace overview from the server.');
    } finally {
      setOverviewLoading(false);
    }
  }, []);

  useEffect(() => {
    loadStatus();
  }, [loadStatus]);

  useEffect(() => {
    if (token) {
      loadOverview(token);
    }
  }, [token, loadOverview]);

  const handleSetupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);

    if (password.length < 8) {
      setAuthError('Password must be at least 8 characters long.');
      return;
    }
    if (password !== confirmPassword) {
      setAuthError('Passwords do not match.');
      return;
    }

    setAuthBusy(true);
    try {
      const res = await fetch('/api/admin/setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim(), password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setAuthError(data.error || 'Could not complete admin setup.');
        return;
      }
      setPassword('');
      setConfirmPassword('');
      setAdminStatus((prev) => ({ ...prev, configured: true, needsSetup: false }));
      if (data.token) {
        setToken(data.token);
      } else {
        setActionMessage('Admin password set. You can now sign in.');
      }
    } catch {
      setAuthError('Network error while setting up admin access.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthBusy(true);
    try {
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim(), password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setAuthError(data.error || 'Invalid email or password.');
        return;
      }
      setPassword('');
      setToken(data.token);
    } catch {
      setAuthError('Network error while signing in.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSignOut = async () => {
    const activeToken = token;
    setToken(null);
    setOverview(null);
    setActionMessage(null);
    setConfirmDeleteId(null);
    setConfirmClearJobs(false);
    if (activeToken) {
      try {
        await fetch('/api/admin/logout', {
          method: 'POST',
          headers: { Authorization: `Bearer ${activeToken}` },
        });
      } catch {
        // Ignore network errors on logout
      }
    }
    loadStatus();
  };

  const handleDeleteDocument = async (id: string) => {
    if (!token) return;
    setBusyActionId(id);
    setActionMessage(null);
    setOverviewError(null);
    try {
      const res = await fetch(`/api/admin/documents/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401 || res.status === 403) {
        setToken(null);
        setOverview(null);
        setAuthError('Session expired. Please sign in again.');
        return;
      }
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setOverviewError(data.error || 'Failed to delete document.');
        return;
      }
      setConfirmDeleteId(null);
      setActionMessage('Document deleted from server storage.');
      onDocumentsChanged?.();
      await loadOverview(token);
    } catch {
      setOverviewError('Network error while deleting document.');
    } finally {
      setBusyActionId(null);
    }
  };

  const handleClearJobs = async () => {
    if (!token) return;
    setBusyActionId('clear-jobs');
    setActionMessage(null);
    setOverviewError(null);
    try {
      const res = await fetch('/api/admin/jobs/clear', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401 || res.status === 403) {
        setToken(null);
        setOverview(null);
        setAuthError('Session expired. Please sign in again.');
        return;
      }
      if (!res.ok) {
        setOverviewError('Failed to clear processing logs.');
        return;
      }
      setConfirmClearJobs(false);
      setActionMessage('Processing job history cleared.');
      await loadOverview(token);
    } catch {
      setOverviewError('Network error while clearing job logs.');
    } finally {
      setBusyActionId(null);
    }
  };

  if (statusLoading) {
    return (
      <div className="flex-1 flex items-center justify-center p-6">
        <div className="flex items-center gap-3 text-light-on-surface-variant dark:text-dark-on-surface-variant font-mono text-xs">
          <RefreshCw className="w-4 h-4 animate-spin" />
          <span>Checking Ninja Admin status...</span>
        </div>
      </div>
    );
  }

  if (!token) {
    const isSetup = adminStatus.needsSetup;

    return (
      <div className="flex-1 flex items-center justify-center p-6">
        <div className="w-full max-w-md rounded-xl border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low p-6 md:p-8 shadow-e2">
          <div className="flex items-center gap-3 mb-6">
            <div className="w-10 h-10 rounded-lg bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary dark:text-dark-on-primary-container flex items-center justify-center shrink-0">
              {isSetup ? <Shield className="w-5 h-5" /> : <Lock className="w-5 h-5" />}
            </div>
            <div>
              <h1 className="font-headline text-lg font-semibold text-light-on-surface dark:text-dark-on-surface leading-tight">
                {isSetup ? 'Claim Ninja Admin Access' : 'Ninja Admin Portal'}
              </h1>
              <p className="font-mono text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant mt-0.5">
                {isSetup
                  ? 'First-run owner password setup'
                  : `Restricted access · Admin: ${adminStatus.adminName || 'Ninja'}`}
              </p>
            </div>
          </div>

          {isSetup && (
            <div className="mb-5 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 flex items-start gap-2.5 text-xs text-light-on-surface dark:text-dark-on-surface">
              <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
              <p className="leading-relaxed">
                No admin password has been set yet. Create a strong password (8+ characters) for
                your owner email to lock down the portal before sharing this site globally.
              </p>
            </div>
          )}

          {authError && (
            <div
              role="alert"
              className="mb-4 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2.5 text-xs text-red-600 dark:text-red-400"
            >
              {authError}
            </div>
          )}

          {actionMessage && (
            <div className="mb-4 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2.5 text-xs text-emerald-700 dark:text-emerald-400 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{actionMessage}</span>
            </div>
          )}

          <form onSubmit={isSetup ? handleSetupSubmit : handleLoginSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="admin-email"
                className="block font-label text-xs font-medium text-light-on-surface dark:text-dark-on-surface mb-1.5"
              >
                Owner Email
              </label>
              <input
                id="admin-email"
                type="email"
                required
                autoComplete="username"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="ninja94650@gmail.com"
                className="w-full rounded border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container px-3 py-2 text-sm text-light-on-surface dark:text-dark-on-surface focus:border-light-primary dark:focus:border-dark-primary focus:outline-none focus:ring-1 focus:ring-light-primary dark:focus:ring-dark-primary"
              />
            </div>

            <div>
              <label
                htmlFor="admin-password"
                className="block font-label text-xs font-medium text-light-on-surface dark:text-dark-on-surface mb-1.5"
              >
                {isSetup ? 'Create Admin Password' : 'Password'}
              </label>
              <input
                id="admin-password"
                type="password"
                required
                minLength={isSetup ? 8 : undefined}
                autoComplete={isSetup ? 'new-password' : 'current-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={isSetup ? 'At least 8 characters' : 'Enter password'}
                className="w-full rounded border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container px-3 py-2 text-sm text-light-on-surface dark:text-dark-on-surface focus:border-light-primary dark:focus:border-dark-primary focus:outline-none focus:ring-1 focus:ring-light-primary dark:focus:ring-dark-primary"
              />
            </div>

            {isSetup && (
              <div>
                <label
                  htmlFor="admin-password-confirm"
                  className="block font-label text-xs font-medium text-light-on-surface dark:text-dark-on-surface mb-1.5"
                >
                  Confirm Password
                </label>
                <input
                  id="admin-password-confirm"
                  type="password"
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter password"
                  className="w-full rounded border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container px-3 py-2 text-sm text-light-on-surface dark:text-dark-on-surface focus:border-light-primary dark:focus:border-dark-primary focus:outline-none focus:ring-1 focus:ring-light-primary dark:focus:ring-dark-primary"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={authBusy}
              className="w-full inline-flex items-center justify-center gap-2 rounded bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary dark:text-dark-on-primary-container px-4 py-2.5 font-label text-sm font-medium hover:opacity-95 disabled:opacity-60 transition-opacity cursor-pointer"
            >
              {authBusy ? (
                <RefreshCw className="w-4 h-4 animate-spin" />
              ) : isSetup ? (
                <ShieldCheck className="w-4 h-4" />
              ) : (
                <Lock className="w-4 h-4" />
              )}
              <span>{isSetup ? 'Set Password & Open Portal' : 'Sign In as Ninja'}</span>
            </button>
          </form>

          <p className="mt-5 font-mono text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant text-center">
            Sessions stay in memory only and clear on reload or sign-out.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 p-4 md:p-6 lg:p-8 max-w-6xl w-full mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-light-outline-variant dark:border-dark-outline-variant pb-5">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary dark:text-dark-on-primary-container flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <h1 className="font-headline text-xl font-semibold text-light-on-surface dark:text-dark-on-surface">
              Ninja Admin Portal
            </h1>
            <p className="font-mono text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant mt-0.5">
              Authenticated as {overview?.adminName || 'Ninja'} · Server & workspace controls
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => loadOverview(token)}
            disabled={overviewLoading}
            className="inline-flex items-center gap-2 rounded border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low px-3 py-2 font-label text-xs font-medium text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container dark:hover:bg-dark-surface-container-high transition-colors cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${overviewLoading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>

          <button
            type="button"
            onClick={handleSignOut}
            className="inline-flex items-center gap-2 rounded border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low px-3 py-2 font-label text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-500/10 transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </div>

      {overviewError && (
        <div
          role="alert"
          className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-600 dark:text-red-400"
        >
          {overviewError}
        </div>
      )}

      {actionMessage && (
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-700 dark:text-emerald-400 flex items-center justify-between gap-3">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            {actionMessage}
          </span>
          <button
            type="button"
            onClick={() => setActionMessage(null)}
            className="font-mono text-[11px] underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-lg border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low p-4">
          <div className="flex items-center justify-between text-light-on-surface-variant dark:text-dark-on-surface-variant mb-2">
            <span className="font-label text-xs">Server Uptime</span>
            <Activity className="w-4 h-4" />
          </div>
          <div className="font-headline text-2xl font-semibold text-light-on-surface dark:text-dark-on-surface">
            {overview ? formatUptime(overview.uptimeSeconds) : '—'}
          </div>
          <div className="font-mono text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant mt-1">
            Storage: {overview?.storageMode || 'loading'}
          </div>
        </div>

        <div className="rounded-lg border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low p-4">
          <div className="flex items-center justify-between text-light-on-surface-variant dark:text-dark-on-surface-variant mb-2">
            <span className="font-label text-xs">Stored Documents</span>
            <FileText className="w-4 h-4" />
          </div>
          <div className="font-headline text-2xl font-semibold text-light-on-surface dark:text-dark-on-surface">
            {overview?.totals.documents ?? 0}
          </div>
          <div className="font-mono text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant mt-1">
            Active records on server
          </div>
        </div>

        <div className="rounded-lg border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low p-4">
          <div className="flex items-center justify-between text-light-on-surface-variant dark:text-dark-on-surface-variant mb-2">
            <span className="font-label text-xs">Total Footprint</span>
            <HardDrive className="w-4 h-4" />
          </div>
          <div className="font-headline text-2xl font-semibold text-light-on-surface dark:text-dark-on-surface">
            {formatBytes(overview?.totals.totalBytes ?? 0)}
          </div>
          <div className="font-mono text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant mt-1">
            Across tracked documents
          </div>
        </div>

        <div className="rounded-lg border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low p-4">
          <div className="flex items-center justify-between text-light-on-surface-variant dark:text-dark-on-surface-variant mb-2">
            <span className="font-label text-xs">Processing Jobs</span>
            <Database className="w-4 h-4" />
          </div>
          <div className="font-headline text-2xl font-semibold text-light-on-surface dark:text-dark-on-surface">
            {overview?.totals.jobs ?? 0}
          </div>
          <div className="font-mono text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant mt-1">
            Supabase: {overview?.supabaseConfigured ? 'Connected' : 'Local'}
          </div>
        </div>
      </div>

      {/* Documents Table */}
      <section className="rounded-lg border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low overflow-hidden">
        <div className="px-4 py-3 border-b border-light-outline-variant dark:border-dark-outline-variant flex items-center justify-between">
          <h2 className="font-headline text-sm font-semibold text-light-on-surface dark:text-dark-on-surface">
            Document Management
          </h2>
          <span className="font-mono text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
            {overview?.documents.length ?? 0} items
          </span>
        </div>

        {!overview || overview.documents.length === 0 ? (
          <div className="px-4 py-8 text-center text-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
            No documents are currently stored on the server.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-light-surface-container-low dark:bg-dark-surface-container font-mono text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant border-b border-light-outline-variant dark:border-dark-outline-variant">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Name</th>
                  <th className="px-4 py-2.5 font-medium">Pages</th>
                  <th className="px-4 py-2.5 font-medium">Size</th>
                  <th className="px-4 py-2.5 font-medium">Updated</th>
                  <th className="px-4 py-2.5 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-light-outline-variant dark:divide-dark-outline-variant">
                {overview.documents.map((doc) => (
                  <tr
                    key={doc.id}
                    className="hover:bg-light-surface-container-low/60 dark:hover:bg-dark-surface-container/60"
                  >
                    <td className="px-4 py-3 font-medium text-light-on-surface dark:text-dark-on-surface max-w-xs truncate">
                      {doc.name}
                    </td>
                    <td className="px-4 py-3 font-mono text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      {doc.page_count}
                    </td>
                    <td className="px-4 py-3 font-mono text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      {formatBytes(doc.size_bytes)}
                    </td>
                    <td className="px-4 py-3 font-mono text-light-on-surface-variant dark:text-dark-on-surface-variant whitespace-nowrap">
                      {new Date(doc.updated_at).toLocaleString()}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      {confirmDeleteId === doc.id ? (
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            disabled={busyActionId === doc.id}
                            onClick={() => handleDeleteDocument(doc.id)}
                            className="px-2.5 py-1 rounded bg-red-600 text-white font-label text-[11px] font-medium hover:bg-red-700 cursor-pointer disabled:opacity-60"
                          >
                            {busyActionId === doc.id ? 'Deleting...' : 'Confirm'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-2 py-1 rounded border border-light-outline-variant dark:border-dark-outline-variant font-label text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(doc.id)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-light-outline-variant dark:border-dark-outline-variant text-red-600 dark:text-red-400 hover:bg-red-500/10 font-label text-[11px] cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Delete</span>
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Processing Jobs Log */}
      <section className="rounded-lg border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low overflow-hidden">
        <div className="px-4 py-3 border-b border-light-outline-variant dark:border-dark-outline-variant flex items-center justify-between gap-3">
          <div>
            <h2 className="font-headline text-sm font-semibold text-light-on-surface dark:text-dark-on-surface">
              Recent Processing Jobs
            </h2>
          </div>

          {overview && overview.jobs.length > 0 && (
            confirmClearJobs ? (
              <div className="inline-flex items-center gap-2">
                <button
                  type="button"
                  disabled={busyActionId === 'clear-jobs'}
                  onClick={handleClearJobs}
                  className="px-2.5 py-1 rounded bg-red-600 text-white font-label text-[11px] font-medium hover:bg-red-700 cursor-pointer disabled:opacity-60"
                >
                  {busyActionId === 'clear-jobs' ? 'Clearing...' : 'Confirm Clear'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClearJobs(false)}
                  className="px-2 py-1 rounded border border-light-outline-variant dark:border-dark-outline-variant font-label text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmClearJobs(true)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-light-outline-variant dark:border-dark-outline-variant font-label text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-red-600 dark:hover:text-red-400 hover:bg-red-500/10 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Clear Logs</span>
              </button>
            )
          )}
        </div>

        {!overview || overview.jobs.length === 0 ? (
          <div className="px-4 py-8 text-center text-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
            No processing jobs recorded yet.
          </div>
        ) : (
          <div className="divide-y divide-light-outline-variant dark:divide-dark-outline-variant">
            {overview.jobs.map((job) => (
              <div
                key={job.id}
                className="px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-light-surface-container dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface shrink-0">
                    {job.tool}
                  </span>
                  <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant truncate">
                    {String(
                      job.output_metadata?.label ||
                        job.input_metadata?.documentName ||
                        'Workspace job',
                    )}
                  </span>
                </div>
                <div className="flex items-center gap-3 font-mono text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant shrink-0">
                  <span className="text-emerald-600 dark:text-emerald-400">{job.status}</span>
                  <span>{new Date(job.created_at).toLocaleString()}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
