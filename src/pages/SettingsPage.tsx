import { useState, type FormEvent } from 'react';
import { AlertCircle, CheckCircle2, Download, Loader2, LogIn, LogOut, Trash2 } from 'lucide-react';
import type {
  ActionItemRecord,
  MeetingRecord,
  ServerHealth,
  UserProfile,
} from '../types';
import { buildBackupPayload, triggerFileDownload } from '../lib/exportUtils';
import { formatShortDate } from '../lib/validation';

interface SettingsPageProps {
  profile: UserProfile;
  meetings: MeetingRecord[];
  actionItems: ActionItemRecord[];
  serverHealth: ServerHealth | null;
  storageMode: 'cloud' | 'local';
  onUpdateProfile: (
    updates: Partial<Pick<UserProfile, 'displayName' | 'roleTitle' | 'organization' | 'aiConsentAcknowledged'>>
  ) => Promise<void>;
  onOpenAccountModal: (tab: 'login' | 'register') => void;
  onLogout: () => Promise<void>;
  onDeleteMeeting: (meetingId: string, linkedItemIds: string[]) => Promise<void>;
  onDeleteAllData: () => Promise<void>;
  onRefresh: () => Promise<void>;
}

export function SettingsPage({
  profile,
  meetings,
  actionItems,
  serverHealth,
  storageMode,
  onUpdateProfile,
  onOpenAccountModal,
  onLogout,
  onDeleteMeeting,
  onDeleteAllData,
  onRefresh,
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

      {/* Account Login / Logout */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-sm font-semibold text-[#0F172A]">Account</h2>
          {profile.isRegistered && profile.accountEmail ? (
            <p className="text-xs text-slate-600 mt-1">
              Signed in as <strong className="text-slate-900">{profile.accountEmail}</strong>. Logging out returns to a fresh guest workspace without deleting your saved account records.
            </p>
          ) : (
            <p className="text-xs text-slate-600 mt-1">
              You&apos;re using an instant guest workspace. Sign in or create an optional local account to protect and revisit your archive anytime.
            </p>
          )}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {profile.isRegistered ? (
            <button
              type="button"
              onClick={async () => {
                setError('');
                try {
                  await onLogout();
                  setNotice('Signed out successfully.');
                } catch (err) {
                  setError(err instanceof Error ? err.message : 'Unable to log out.');
                }
              }}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" />
              Log Out
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={() => onOpenAccountModal('login')}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer whitespace-nowrap"
              >
                <LogIn className="w-3.5 h-3.5" />
                Sign In
              </button>
              <button
                type="button"
                onClick={() => onOpenAccountModal('register')}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#5B42C6] rounded-lg hover:bg-[#4A33AC] cursor-pointer whitespace-nowrap"
              >
                Create Account
              </button>
            </>
          )}
        </div>
      </section>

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
            <label className="block text-xs font-medium text-slate-700 mb-1">Anonymous Workspace ID</label>
            <input
              type="text"
              value={profile.uid}
              disabled
              className="w-full px-3 py-2 text-xs font-mono bg-slate-50 text-slate-500 border border-slate-200 rounded-lg"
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

      {/* Storage & Privacy Summary */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <h2 className="text-sm font-semibold text-[#0F172A]">Privacy &amp; data storage</h2>
        <div className="divide-y divide-slate-100 text-xs">
          <div className="py-2.5 flex items-center justify-between gap-4">
            <span className="text-slate-600">Where your records are stored</span>
            <span className="text-slate-900 font-semibold">
              {storageMode === 'cloud'
                ? 'Private cloud workspace'
                : 'This browser (local storage)'}
            </span>
          </div>
          <div className="py-2.5 flex items-center justify-between gap-4">
            <span className="text-slate-600">Workspace access</span>
            <span className="text-slate-900 font-medium">
              {storageMode === 'cloud'
                ? 'Automatic private session (no sign-in required)'
                : 'Instant browser workspace (no sign-in required)'}
            </span>
          </div>
          <div className="py-2.5 flex items-center justify-between gap-4">
            <span className="text-slate-600">AI analysis</span>
            <span
              className={`font-semibold ${
                serverHealth?.aiConfigured ? 'text-emerald-700' : 'text-slate-600'
              }`}
            >
              {serverHealth === null
                ? 'Checking...'
                : serverHealth.aiConfigured
                  ? 'Available'
                  : 'Currently unavailable'}
            </span>
          </div>
        </div>

        <div className="pt-2 space-y-2 text-xs text-slate-600 leading-relaxed">
          {storageMode === 'cloud' ? (
            <>
              <p>
                <strong>Your data stays private:</strong> Saved meetings, summaries, decisions, action items, deadlines, and workspace preferences are stored privately in the cloud for your session only. Other visitors cannot view or edit your records. Unsaved drafts are temporarily held in your browser so refreshing does not lose your work.
              </p>
              <p>
                <strong>Keep a backup:</strong> Because SmartRecap works without passwords or accounts, clearing site cookies will disconnect this browser from your existing workspace. Download a JSON backup periodically under <strong>Reports &amp; Export</strong>.
              </p>
            </>
          ) : (
            <p>
              <strong>Your data stays on this device:</strong> Saved meetings, summaries, decisions, action items, preferences, and drafts are stored privately in this browser. Download a JSON backup periodically under <strong>Reports &amp; Export</strong> to safeguard your archive or move it to another device.
            </p>
          )}
          <p>
            <strong>AI consent &amp; review:</strong> Meeting text is only sent for AI analysis after you give explicit consent, and is not retained in SmartRecap&apos;s AI session history. Nothing is added to your meeting archive until you review and approve it.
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
            Clear all workspace data
          </h2>
          <p className="text-xs text-slate-600 mt-1">
            {storageMode === 'cloud'
              ? 'Permanently deletes your anonymous cloud session, all saved meetings, decisions, action items, and browser drafts. A brand-new empty workspace will be created afterwards. This action cannot be reversed.'
              : 'Permanently erases all meetings, decisions, action items, profile settings, and drafts stored in this browser. A fresh empty workspace will be created afterwards. This action cannot be reversed.'}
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
