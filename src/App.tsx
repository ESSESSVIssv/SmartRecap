import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckSquare,
  Download,
  FileText,
  FolderOpen,
  LayoutDashboard,
  Loader2,
  LogIn,
  LogOut,
  Menu,
  Search,
  Settings,
  X,
} from 'lucide-react';
import {
  clearAllLocalData,
  createLocalActionItem,
  deleteLocalActionItem,
  deleteLocalMeetingAndItems,
  getLocalProfile,
  importLocalBackup,
  listLegacyGuestActionItems,
  listLegacyGuestMeetings,
  listLocalActionItems,
  listLocalMeetings,
  LOCAL_UID,
  loginLocalBrowserAccount,
  logoutLocalBrowserAccount,
  registerLocalBrowserAccount,
  saveLocalMeetingWithItems,
  updateLocalActionItem,
  updateLocalProfile,
} from './lib/localStore';
import {
  createCloudActionItem,
  deleteAllCloudData,
  deleteCloudActionItem,
  deleteCloudMeeting,
  fetchWorkspaceData,
  importCloudBackup,
  initAnonymousSession,
  loginCloudAccount,
  logoutCloudAccount,
  registerCloudAccount,
  saveCloudMeetingWithItems,
  updateCloudActionItem,
  updateCloudProfile,
} from './lib/workspaceApi';
import { fetchServerHealth } from './lib/aiClient';
import type {
  ActionItemDraft,
  ActionItemRecord,
  ActionPriority,
  ActionStatus,
  AppPage,
  MeetingRecord,
  ServerHealth,
  SmartRecapBackup,
  UserProfile,
} from './types';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AccountModal } from './components/AccountModal';
import { DashboardPage } from './pages/DashboardPage';
import { CapturePage } from './pages/CapturePage';
import { LibraryPage } from './pages/LibraryPage';
import { MeetingDetailPage } from './pages/MeetingDetailPage';
import { TasksPage } from './pages/TasksPage';
import { MemorySearchPage } from './pages/MemorySearchPage';
import { ExportsPage } from './pages/ExportsPage';
import { SettingsPage } from './pages/SettingsPage';

const NAV_ITEMS: Array<{ id: AppPage; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'capture', label: 'Create Meeting', icon: FileText },
  { id: 'library', label: 'Meeting Memory', icon: FolderOpen },
  { id: 'tasks', label: 'Action Items', icon: CheckSquare },
  { id: 'search', label: 'Ask SmartRecap', icon: Search },
  { id: 'exports', label: 'Reports & Export', icon: Download },
  { id: 'settings', label: 'Settings & Privacy', icon: Settings },
];

const EMPTY_PROFILE: UserProfile = {
  uid: '',
  displayName: 'Personal Workspace',
  email: 'Private anonymous workspace',
  roleTitle: '',
  organization: '',
  aiConsentAcknowledged: false,
};

function shortSessionId(uid: string): string {
  if (!uid) return 'Private session';
  if (uid.length <= 16) return uid;
  return `${uid.slice(0, 11)}…${uid.slice(-4)}`;
}

function SmartRecapApp() {
  const [profile, setProfile] = useState<UserProfile>(EMPTY_PROFILE);
  const [storageMode, setStorageMode] = useState<'cloud' | 'local'>('cloud');
  const [page, setPage] = useState<AppPage>('dashboard');
  const [selectedMeetingId, setSelectedMeetingId] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [meetings, setMeetings] = useState<MeetingRecord[]>([]);
  const [actionItems, setActionItems] = useState<ActionItemRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [sessionReady, setSessionReady] = useState(false);
  const [dataError, setDataError] = useState('');
  const [serverHealth, setServerHealth] = useState<ServerHealth | null>(null);

  const [legacyBrowserCount, setLegacyBrowserCount] = useState(0);
  const [migratingLegacy, setMigratingLegacy] = useState(false);

  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [accountModalTab, setAccountModalTab] = useState<'login' | 'register'>('login');
  const [loggingOut, setLoggingOut] = useState(false);

  const loadLocalWorkspace = useCallback(() => {
    setProfile(getLocalProfile());
    setMeetings(listLocalMeetings());
    setActionItems(listLocalActionItems());
    setLegacyBrowserCount(0);
  }, []);

  const loadCloudWorkspace = useCallback(async () => {
    const workspace = await fetchWorkspaceData();
    setProfile(workspace.profile);
    setMeetings(workspace.meetings);
    setActionItems(workspace.actionItems);
    if (workspace.meetings.length === 0) {
      const legacyMeetings = listLegacyGuestMeetings();
      setLegacyBrowserCount(legacyMeetings.length);
    } else {
      setLegacyBrowserCount(0);
    }
  }, []);

  const bootstrapSession = useCallback(async () => {
    setLoading(true);
    setDataError('');
    try {
      const session = await initAnonymousSession();
      if (session.mode === 'cloud') {
        setStorageMode('cloud');
        setProfile(session.profile);
        setSessionReady(true);
        await loadCloudWorkspace();
      } else {
        setStorageMode('local');
        loadLocalWorkspace();
        setSessionReady(true);
      }
    } catch (err) {
      setSessionReady(false);
      setDataError(
        err instanceof Error ? err.message : 'Unable to connect to your private cloud workspace.'
      );
    } finally {
      setLoading(false);
    }
  }, [loadCloudWorkspace, loadLocalWorkspace]);

  useEffect(() => {
    bootstrapSession();
    fetchServerHealth()
      .then((h) => setServerHealth(h))
      .catch(() => setServerHealth(null));
  }, [bootstrapSession]);

  const handleRefresh = useCallback(async () => {
    setDataError('');
    if (storageMode === 'local') {
      loadLocalWorkspace();
      return;
    }
    try {
      await loadCloudWorkspace();
    } catch (err) {
      setDataError(err instanceof Error ? err.message : 'Unable to refresh cloud workspace.');
      throw err;
    }
  }, [loadCloudWorkspace, loadLocalWorkspace, storageMode]);

  const handleMigrateLegacy = async () => {
    setMigratingLegacy(true);
    setDataError('');
    try {
      const legacyMeetings = listLegacyGuestMeetings();
      const legacyTasks = listLegacyGuestActionItems();
      const backup: SmartRecapBackup = {
        app: 'SmartRecap',
        version: 1,
        exportedAt: new Date().toISOString(),
        meetings: legacyMeetings,
        actionItems: legacyTasks,
      };
      await importCloudBackup(backup);
      clearAllLocalData();
      setLegacyBrowserCount(0);
      await loadCloudWorkspace();
    } catch (err) {
      setDataError(err instanceof Error ? err.message : 'Unable to import previous browser meetings.');
    } finally {
      setMigratingLegacy(false);
    }
  };

  const handleSaveMeeting = useCallback(
    async (meeting: MeetingRecord, draftItems: ActionItemDraft[], existingItemIds: string[] = []) => {
      if (storageMode === 'local') {
        saveLocalMeetingWithItems(meeting, draftItems, existingItemIds);
        return;
      }
      await saveCloudMeetingWithItems(meeting, draftItems, existingItemIds);
    },
    [storageMode]
  );

  const handleDeleteMeeting = useCallback(
    async (meetingId: string, linkedItemIds: string[]) => {
      if (storageMode === 'local') {
        deleteLocalMeetingAndItems(meetingId, linkedItemIds);
        return;
      }
      await deleteCloudMeeting(meetingId);
    },
    [storageMode]
  );

  const handleCreateTask = useCallback(
    async (item: {
      meetingId: string;
      meetingTitle: string;
      meetingDate: string;
      description: string;
      assignee: string;
      deadline: string;
      priority: ActionPriority;
      status: ActionStatus;
    }) => {
      if (storageMode === 'local') {
        createLocalActionItem(item);
        return;
      }
      await createCloudActionItem(item);
    },
    [storageMode]
  );

  const handleUpdateTask = useCallback(
    async (
      itemId: string,
      updates: Partial<Pick<ActionItemRecord, 'description' | 'assignee' | 'deadline' | 'priority' | 'status' | 'evidenceQuote'>>
    ) => {
      if (storageMode === 'local') {
        updateLocalActionItem(itemId, updates);
        return;
      }
      await updateCloudActionItem(itemId, updates);
    },
    [storageMode]
  );

  const handleDeleteTask = useCallback(
    async (itemId: string) => {
      if (storageMode === 'local') {
        deleteLocalActionItem(itemId);
        return;
      }
      await deleteCloudActionItem(itemId);
    },
    [storageMode]
  );

  const handleImportBackup = useCallback(
    async (backup: SmartRecapBackup) => {
      if (storageMode === 'local') {
        return importLocalBackup(backup);
      }
      return importCloudBackup(backup);
    },
    [storageMode]
  );

  const handleUpdateProfile = useCallback(
    async (
      updates: Partial<Pick<UserProfile, 'displayName' | 'roleTitle' | 'organization' | 'aiConsentAcknowledged'>>
    ) => {
      if (storageMode === 'local') {
        const updated = updateLocalProfile(updates);
        setProfile(updated);
        return;
      }
      const updated = await updateCloudProfile(updates);
      setProfile(updated);
    },
    [storageMode]
  );

  const handleDeleteAllData = useCallback(async () => {
    if (storageMode === 'local') {
      clearAllLocalData();
      try {
        localStorage.removeItem(`smartrecap_draft_${profile.uid}`);
      } catch {
        // Ignore storage errors
      }
      setSelectedMeetingId(null);
      setPage('dashboard');
      loadLocalWorkspace();
      return;
    }

    await deleteAllCloudData();
    try {
      localStorage.removeItem(`smartrecap_draft_${profile.uid}`);
      localStorage.removeItem(`smartrecap_draft_${LOCAL_UID}`);
    } catch {
      // Ignore storage errors
    }
    setMeetings([]);
    setActionItems([]);
    setSelectedMeetingId(null);
    setPage('dashboard');
    await bootstrapSession();
  }, [bootstrapSession, loadLocalWorkspace, profile.uid, storageMode]);

  const handleOpenAccountModal = (tab: 'login' | 'register' = 'login') => {
    setAccountModalTab(tab);
    setAccountModalOpen(true);
    setMobileMenuOpen(false);
  };

  const handleLogin = useCallback(
    async (input: { email: string; password: string }) => {
      setDataError('');
      if (storageMode === 'local') {
        const nextProfile = await loginLocalBrowserAccount(input);
        setProfile(nextProfile);
        setSelectedMeetingId(null);
        setPage('dashboard');
        loadLocalWorkspace();
        return;
      }
      const res = await loginCloudAccount(input);
      setProfile(res.profile);
      setSelectedMeetingId(null);
      setPage('dashboard');
      await loadCloudWorkspace();
    },
    [loadCloudWorkspace, loadLocalWorkspace, storageMode]
  );

  const handleRegister = useCallback(
    async (input: { email: string; password: string; displayName: string }) => {
      setDataError('');
      if (storageMode === 'local') {
        const nextProfile = await registerLocalBrowserAccount(input);
        setProfile(nextProfile);
        loadLocalWorkspace();
        return;
      }
      const res = await registerCloudAccount(input);
      setProfile(res.profile);
      await loadCloudWorkspace();
    },
    [loadCloudWorkspace, loadLocalWorkspace, storageMode]
  );

  const handleLogout = useCallback(async () => {
    setLoggingOut(true);
    setDataError('');
    try {
      setSelectedMeetingId(null);
      setPage('dashboard');
      setMobileMenuOpen(false);
      if (storageMode === 'local') {
        logoutLocalBrowserAccount();
        loadLocalWorkspace();
        return;
      }
      const res = await logoutCloudAccount();
      setProfile(res.profile);
      await loadCloudWorkspace();
    } catch (err) {
      setDataError(err instanceof Error ? err.message : 'Unable to log out.');
      throw err;
    } finally {
      setLoggingOut(false);
    }
  }, [loadCloudWorkspace, loadLocalWorkspace, storageMode]);

  const handleOpenMeeting = (meetingId: string) => {
    setSelectedMeetingId(meetingId);
    setPage('meeting-detail');
    setMobileMenuOpen(false);
  };

  const handleNavigate = (target: AppPage) => {
    setPage(target);
    setMobileMenuOpen(false);
  };

  const selectedMeeting = selectedMeetingId
    ? meetings.find((m) => m.id === selectedMeetingId) || null
    : null;
  const selectedMeetingTasks = selectedMeeting
    ? actionItems.filter((t) => t.meetingId === selectedMeeting.id)
    : [];

  const sidebarCaption = profile.isRegistered && profile.accountEmail
    ? profile.accountEmail
    : storageMode === 'cloud'
      ? shortSessionId(profile.uid)
      : 'Saved privately in browser';

  return (
    <div className="min-h-screen bg-[#FAF9F7] text-[#0F172A] flex">
      {/* Desktop Dark Navy Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 bg-[#0F172A] text-slate-200 border-r border-slate-800 sticky top-0 h-screen">
        <div className="h-16 px-6 flex items-center border-b border-slate-800">
          <button
            type="button"
            onClick={() => handleNavigate('dashboard')}
            className="font-display text-lg font-bold tracking-tight text-white cursor-pointer whitespace-nowrap"
          >
            SmartRecap
          </button>
        </div>

        <nav className="flex-1 px-3 py-5 space-y-1 overflow-y-auto" aria-label="Workspace navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active =
              page === item.id || (page === 'meeting-detail' && item.id === 'library');
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavigate(item.id)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[#1E293B] text-white'
                    : 'text-slate-300 hover:bg-[#1E293B]/60 hover:text-white'
                }`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-indigo-300' : 'text-slate-400'}`} />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-800 space-y-2.5">
          <div className="px-2">
            <p className="text-xs font-medium text-white truncate">
              {profile.displayName || 'Personal Workspace'}
            </p>
            <p className={`text-[11px] text-slate-400 truncate mt-0.5 ${!profile.isRegistered && storageMode === 'cloud' ? 'font-mono' : ''}`}>
              {sidebarCaption}
            </p>
          </div>
          {profile.isRegistered ? (
            <button
              type="button"
              disabled={loggingOut}
              onClick={handleLogout}
              className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-slate-200 bg-[#1E293B] hover:bg-slate-700 rounded-lg transition-colors cursor-pointer disabled:opacity-60"
            >
              {loggingOut ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <LogOut className="w-3.5 h-3.5" />}
              Log out
            </button>
          ) : (
            <button
              type="button"
              onClick={() => handleOpenAccountModal('login')}
              className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-slate-200 bg-[#1E293B] hover:bg-slate-700 rounded-lg transition-colors cursor-pointer"
            >
              <LogIn className="w-3.5 h-3.5" />
              Sign in / Create account
            </button>
          )}
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/50"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-64 max-w-[82vw] bg-[#0F172A] text-slate-200 flex flex-col h-full">
            <div className="h-16 px-5 flex items-center justify-between border-b border-slate-800">
              <span className="font-display text-lg font-bold text-white">SmartRecap</span>
              <button
                type="button"
                aria-label="Close navigation"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active =
                  page === item.id || (page === 'meeting-detail' && item.id === 'library');
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleNavigate(item.id)}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-lg cursor-pointer ${
                      active ? 'bg-[#1E293B] text-white' : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-slate-800 space-y-2.5">
              <div>
                <p className="text-xs font-medium text-white truncate">
                  {profile.displayName || 'Personal Workspace'}
                </p>
                <p className={`text-[11px] text-slate-400 truncate mt-0.5 ${!profile.isRegistered && storageMode === 'cloud' ? 'font-mono' : ''}`}>
                  {sidebarCaption}
                </p>
              </div>
              {profile.isRegistered ? (
                <button
                  type="button"
                  disabled={loggingOut}
                  onClick={handleLogout}
                  className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-slate-200 bg-[#1E293B] rounded-lg cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Log out
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => handleOpenAccountModal('login')}
                  className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-slate-200 bg-[#1E293B] rounded-lg cursor-pointer"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  Sign in / Create account
                </button>
              )}
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Mobile header */}
        <header className="lg:hidden sticky top-0 z-30 h-14 px-4 bg-[#0F172A] text-white flex items-center justify-between border-b border-slate-800">
          <div className="flex items-center gap-3">
            <button
              type="button"
              aria-label="Open navigation menu"
              onClick={() => setMobileMenuOpen(true)}
              className="p-1.5 text-slate-200 hover:text-white cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <span className="font-display font-bold text-base">SmartRecap</span>
          </div>
          <button
            type="button"
            onClick={() => handleNavigate('capture')}
            className="px-3 py-1.5 text-xs font-medium bg-[#5B42C6] rounded-md text-white whitespace-nowrap cursor-pointer"
          >
            New Meeting
          </button>
        </header>

        <main className="flex-1 px-5 py-7 sm:px-8 sm:py-8 lg:px-10 max-w-7xl w-full mx-auto">
          {dataError && (
            <div className="mb-6 p-4 bg-red-50 border border-red-200 rounded-xl flex flex-wrap items-center justify-between gap-3 text-xs text-red-800">
              <div className="flex items-start gap-2.5 min-w-0">
                <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                <span className="break-words">{dataError}</span>
              </div>
              <button
                type="button"
                onClick={bootstrapSession}
                className="px-3 py-1.5 text-xs font-medium bg-white border border-red-300 text-red-800 rounded-lg hover:bg-red-100 cursor-pointer shrink-0"
              >
                Retry
              </button>
            </div>
          )}

          {storageMode === 'cloud' && legacyBrowserCount > 0 && sessionReady && page === 'dashboard' && (
            <div className="mb-6 p-4 bg-indigo-50 border border-indigo-200 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-indigo-950">
              <p>
                Found <strong>{legacyBrowserCount}</strong> meeting(s) previously stored in this browser. Move them into your private cloud workspace?
              </p>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={migratingLegacy}
                  onClick={handleMigrateLegacy}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 font-medium text-white bg-[#5B42C6] rounded-lg hover:bg-[#4A33AC] disabled:opacity-60 cursor-pointer"
                >
                  {migratingLegacy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  Import to Cloud
                </button>
                <button
                  type="button"
                  onClick={() => setLegacyBrowserCount(0)}
                  className="px-3 py-1.5 text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                >
                  Dismiss
                </button>
              </div>
            </div>
          )}

          {page === 'dashboard' && (
            <DashboardPage
              meetings={meetings}
              actionItems={actionItems}
              loading={loading}
              onCaptureNew={() => handleNavigate('capture')}
              onOpenMeeting={handleOpenMeeting}
              onGoToTasks={() => handleNavigate('tasks')}
              onGoToLibrary={() => handleNavigate('library')}
            />
          )}

          {page === 'capture' && (
            <CapturePage
              uid={profile.uid || LOCAL_UID}
              serverHealth={serverHealth}
              onSaveMeeting={(record, draftItems) => handleSaveMeeting(record, draftItems, [])}
              onSaved={async (newMeetingId) => {
                await handleRefresh();
                setSelectedMeetingId(newMeetingId);
                setPage('meeting-detail');
              }}
            />
          )}

          {page === 'library' && (
            <LibraryPage
              meetings={meetings}
              actionItems={actionItems}
              loading={loading}
              onOpenMeeting={handleOpenMeeting}
              onCaptureNew={() => handleNavigate('capture')}
            />
          )}

          {page === 'meeting-detail' && selectedMeeting && (
            <MeetingDetailPage
              meeting={selectedMeeting}
              actionItems={selectedMeetingTasks}
              onBack={() => handleNavigate('library')}
              onSaveMeeting={handleSaveMeeting}
              onDeleteMeeting={handleDeleteMeeting}
              onUpdated={handleRefresh}
              onDeleted={async () => {
                await handleRefresh();
                setSelectedMeetingId(null);
                setPage('library');
              }}
            />
          )}

          {page === 'meeting-detail' && !selectedMeeting && (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
              <p className="text-sm font-medium text-[#0F172A]">Meeting record not found</p>
              <button
                type="button"
                onClick={() => handleNavigate('library')}
                className="mt-4 px-4 py-2 text-xs font-medium text-white bg-[#0F172A] rounded-lg cursor-pointer"
              >
                Return to Meeting Memory
              </button>
            </div>
          )}

          {page === 'tasks' && (
            <TasksPage
              meetings={meetings}
              actionItems={actionItems}
              onCreateTask={handleCreateTask}
              onUpdateTask={handleUpdateTask}
              onDeleteTask={handleDeleteTask}
              onRefresh={handleRefresh}
              onOpenMeeting={handleOpenMeeting}
            />
          )}

          {page === 'search' && (
            <MemorySearchPage
              meetings={meetings}
              actionItems={actionItems}
              serverHealth={serverHealth}
              onOpenMeeting={handleOpenMeeting}
            />
          )}

          {page === 'exports' && (
            <ExportsPage
              meetings={meetings}
              actionItems={actionItems}
              onImportBackup={handleImportBackup}
              onImported={handleRefresh}
            />
          )}

          {page === 'settings' && (
            <SettingsPage
              profile={profile}
              meetings={meetings}
              actionItems={actionItems}
              serverHealth={serverHealth}
              storageMode={storageMode}
              onUpdateProfile={handleUpdateProfile}
              onOpenAccountModal={handleOpenAccountModal}
              onLogout={handleLogout}
              onDeleteMeeting={handleDeleteMeeting}
              onDeleteAllData={handleDeleteAllData}
              onRefresh={handleRefresh}
            />
          )}
        </main>
      </div>

      <AccountModal
        key={`${accountModalOpen}-${accountModalTab}`}
        open={accountModalOpen}
        initialTab={accountModalTab}
        storageMode={storageMode}
        hasExistingMeetings={meetings.length > 0}
        onClose={() => setAccountModalOpen(false)}
        onLogin={handleLogin}
        onRegister={handleRegister}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <SmartRecapApp />
    </ErrorBoundary>
  );
}
