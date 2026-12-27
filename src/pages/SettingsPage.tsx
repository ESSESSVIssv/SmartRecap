import { useState, type FormEvent } from 'react';
import { AlertCircle, CheckCircle2, Download, Loader2, Trash2 } from 'lucide-react';
import type {
  ActionItemRecord,
  MeetingRecord,
  ServerHealth,
  UserProfile,
} from '../types';
import { buildBackupPayload, triggerFileDownload } from '../lib/exportUtils';
import { formatShortDate } from '../lib/validation';

interface SettingsPageProps {
  workspaceMode: 'local' | 'cloud';
  profile: UserProfile;
  meetings: MeetingRecord[];
  actionItems: ActionItemRecord[];
  serverHealth: ServerHealth | null;
  onUpdateProfile: (
    updates: Partial<Pick<UserProfile, 'displayName' | 'roleTitle' | 'organization' | 'aiConsentAcknowledged'>>
  ) => Promise<void>;
  onDeleteMeeting: (meetingId: string, linkedItemIds: string[]) => Promise<void>;
  onDeleteAllData: () => Promise<void>;
  onRefresh: () => Promise<void>;
  onOpenAuth?: () => void;
}

export function SettingsPage({
  workspaceMode,
  profile,
  meetings,
  actionItems,
  serverHealth,
  onUpdateProfile,
  onDeleteMeeting,
  onDeleteAllData,
  onRefresh,
  onOpenAuth,
}: SettingsPageProps) {
  const [displayName, setDisplayName] = useState(profile.displayName || '');
  const [roleTitle, setRoleTitle] = useState(profile.roleTitle || '');
  const [organization, setOrganization] = useState(profile.organization || '');
  const [savingProfile, setSavingProfile] = useState(false);

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [deletingSelected, setDeletingSelected] = useState(false);
  const [confirmWipe, setConfirmWipe] = useState(false);
  const [wipeText, setWipeText] = useState('');
  const [wiping, setWiping] = useState(false);

  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const handleProfileSave = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setSavingProfile(true);
    try {
      await onUpdateProfile({
        displayName: displayName.trim() || profile.displayName,
        roleTitle: roleTitle.trim(),
        organization: organization.trim(),
      });
      await onRefresh();
      setNotice('Profile settings updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save profile.');
    } finally {
      setSavingProfile(false);
    }
  };

  const toggleMeeting = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleDeleteSelected = async () => {
    if (selectedIds.length === 0) return;
    setDeletingSelected(true);
    setError('');
    setNotice('');
    try {
      for (const id of selectedIds) {
        const linked = actionItems.filter((t) => t.meetingId === id).map((t) => t.id);
        await onDeleteMeeting(id, linked);
      }
      setSelectedIds([]);
      await onRefresh();
      setNotice(`Permanently deleted ${selectedIds.length} meeting(s).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete selected meetings.');
    } finally {
      setDeletingSelected(false);
    }
  };

  const handleExportAll = () => {
    const payload = buildBackupPayload(meetings, actionItems);
    triggerFileDownload(
      `smartrecap-all-data-${new Date().toISOString().slice(0, 10)}.json`,
      JSON.stringify(payload, null, 2),
      'application/json;charset=utf-8'
    );
    setNotice('Exported all your SmartRecap data as JSON.');
  };

  const handleDeleteAllAccountData = async () => {
    if (wipeText !== 'DELETE') return;
    setWiping(true);
    setError('');
    try {
      await onDeleteAllData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete account data.');
      setWiping(false);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-[#0F172A]">Settings &amp; Privacy</h1>
        <p className="text-sm text-slate-500 mt-1">
          Manage your workspace profile, inspect storage and AI status, export data, or delete records permanently.
        </p>
      </div>

      {error && (
        <div className="flex items-start gap-2.5 p-4 bg-red-50 border border-red-200 rounded-xl text-xs text-red-800">
          <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {notice && (
        <div className="flex items-start gap-2.5 p-4 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-900">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
          <span>{notice}</span>
        </div>
      )}

      {/* Profile settings */}
      <form
        onSubmit={handleProfileSave}
        className="bg-white border border-slate-200 rounded-xl p-6 space-y-4"
      >
        <h2 className="text-sm font-semibold text-[#0F172A]">Profile settings</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Display name</label>
            <input
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Account / Storage</label>
            <input
              type="text"
              value={profile.email}
              disabled
              className="w-full px-3 py-2 text-sm bg-slate-50 text-slate-500 border border-slate-200 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Role (optional)</label>
            <input
              type="text"
              value={roleTitle}
              onChange={(e) => setRoleTitle(e.target.value)}
              placeholder="e.g., Product Manager"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Organization (optional)</label>
            <input
              type="text"
              value={organization}
              onChange={(e) => setOrganization(e.target.value)}
              placeholder="e.g., Northwind Studio"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
        </div>
        <button
          type="submit"
          disabled={savingProfile}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#0F172A] rounded-lg hover:bg-[#1E293B] disabled:opacity-60 cursor-pointer"
        >
          {savingProfile && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
          Save Profile
        </button>
      </form>

      {/* AI Configuration Status & Data Storage Explanation */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h2 className="text-sm font-semibold text-[#0F172A]">AI processing &amp; data storage</h2>
          {workspaceMode === 'local' && onOpenAuth && (
            <button
              type="button"
              onClick={onOpenAuth}
              className="px-3 py-1.5 text-xs font-medium text-white bg-[#5B42C6] rounded-lg hover:bg-[#4A33AC] cursor-pointer whitespace-nowrap self-start sm:self-auto"
            >
              Sign In for Cloud Sync &amp; AI
            </button>
          )}
        </div>
        <div className="divide-y divide-slate-100 text-xs">
          <div className="py-2.5 flex items-center justify-between gap-4">
            <span className="text-slate-600">Active storage mode</span>
            <span className="text-slate-900 font-semibold">
              {workspaceMode === 'local' ? 'Local Browser Storage (no cloud sync)' : 'Firebase Firestore (per-user cloud sync)'}
            </span>
          </div>
          <div className="py-2.5 flex items-center justify-between gap-4">
            <span className="text-slate-600">Server-side Gemini AI status</span>
            <span
              className={`font-semibold ${
                serverHealth?.aiConfigured ? 'text-emerald-700' : 'text-amber-700'
              }`}
            >
              {serverHealth === null
                ? 'Checking...'
                : serverHealth.aiConfigured
                  ? 'Configured on server'
                  : 'Needs GEMINI_API_KEY in environment variables'}
            </span>
          </div>
          <div className="py-2.5 flex items-center justify-between gap-4">
            <span className="text-slate-600">Gemini analysis &amp; search model</span>
            <span className="font-mono text-slate-800">{serverHealth?.summaryModel || 'gemini-helium'}</span>
          </div>
        </div>

        <div className="pt-2 space-y-2 text-xs text-slate-600 leading-relaxed">
          {workspaceMode === 'local' ? (
            <p>
              <strong>Local mode disclosure:</strong> Your meetings, action items, and drafts are stored strictly in this browser&apos;s <span className="font-mono">localStorage</span>. Nothing is uploaded to any server. Remember to download a JSON backup from Reports &amp; Export before clearing browser data or switching devices.
            </p>
          ) : (
            <p>
              <strong>Cloud mode disclosure:</strong> Approved meetings, action items, and profile data are stored in Google Firebase Firestore under your private user ID, protected by security rules. Unsaved drafts stay temporarily in your browser for refresh recovery.
            </p>
          )}
          <p>
            <strong>AI processing &amp; retention:</strong> Server-side Gemini AI calls require sign-in and explicit consent before sending any meeting text, with stateless processing (<span className="font-mono">store: false</span>) so inputs are not retained in AI session history.
          </p>
        </div>
      </section>

      {/* Export all user data */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-sm font-semibold text-[#0F172A]">Export all user data</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Download all {meetings.length} meeting(s) and {actionItems.length} action item(s) as a single JSON archive.
          </p>
        </div>
        <button
          type="button"
          onClick={handleExportAll}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer whitespace-nowrap shrink-0"
        >
          <Download className="w-3.5 h-3.5" />
          Export All Data
        </button>
      </section>

      {/* Permanently delete selected meetings */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-[#0F172A]">Delete selected meetings</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Permanently remove selected meeting records and their linked action items.
            </p>
          </div>
          <button
            type="button"
            disabled={selectedIds.length === 0 || deletingSelected}
            onClick={handleDeleteSelected}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-red-600 rounded-lg hover:bg-red-700 disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Trash2 className="w-3.5 h-3.5" />
            {deletingSelected ? 'Deleting...' : `Delete Selected (${selectedIds.length})`}
          </button>
        </div>

        {meetings.length === 0 ? (
          <p className="text-xs text-slate-400">No meetings stored.</p>
        ) : (
          <div className="max-h-56 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-lg">
            {meetings.map((m) => (
              <label
                key={m.id}
                className="flex items-center gap-3 px-4 py-2.5 text-xs hover:bg-slate-50 cursor-pointer"
              >
                <input
                  type="checkbox"
                  checked={selectedIds.includes(m.id)}
                  onChange={() => toggleMeeting(m.id)}
                  className="rounded border-slate-300 text-[#5B42C6]"
                />
                <span className="font-medium text-slate-900 truncate flex-1">{m.title}</span>
                <span className="text-slate-400 shrink-0">{formatShortDate(m.dateTime)}</span>
              </label>
            ))}
          </div>
        )}
      </section>

      {/* Permanently delete all data */}
      <section className="bg-white border border-red-200 rounded-xl p-6 space-y-4">
        <div>
          <h2 className="text-sm font-semibold text-red-900">
            {workspaceMode === 'local' ? 'Clear all local workspace data' : 'Permanently delete account data'}
          </h2>
          <p className="text-xs text-slate-600 mt-1">
            {workspaceMode === 'local'
              ? 'Erases all meetings, action items, profile info, and drafts stored in this browser.'
              : 'Erases your profile document, all meetings, all action items, and local browser drafts, then signs you out.'}{' '}
            This action cannot be reversed.
          </p>
        </div>

        {!confirmWipe ? (
          <button
            type="button"
            onClick={() => setConfirmWipe(true)}
            className="px-4 py-2 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg hover:bg-red-100 cursor-pointer"
          >
            Delete All My Data
          </button>
        ) : (
          <div className="p-4 bg-red-50 border border-red-200 rounded-lg space-y-3">
            <p className="text-xs text-red-900">
              Type <span className="font-mono font-bold">DELETE</span> to permanently erase all your SmartRecap records.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={wipeText}
                onChange={(e) => setWipeText(e.target.value)}
                placeholder="Type DELETE"
                className="px-3 py-1.5 text-xs font-mono border border-red-300 rounded-lg bg-white"
              />
              <button
                type="button"
                disabled={wipeText !== 'DELETE' || wiping}
                onClick={handleDeleteAllAccountData}
                className="px-4 py-1.5 text-xs font-medium text-white bg-red-600 rounded-lg hover:bg-red-700 disabled:opacity-50 cursor-pointer"
              >
                {wiping ? 'Erasing...' : 'Confirm Permanent Deletion'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmWipe(false);
                  setWipeText('');
                }}
                className="px-3 py-1.5 text-xs text-slate-700 bg-white border border-slate-300 rounded-lg cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
