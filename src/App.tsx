import { useCallback, useEffect, useState } from 'react';
import {
  onAuthStateChanged,
  sendEmailVerification,
  signOut,
  type User,
} from 'firebase/auth';
import {
  AlertCircle,
  CheckSquare,
  CloudUpload,
  Download,
  FileText,
  FolderOpen,
  LayoutDashboard,
  Loader2,
  LogOut,
  Menu,
  Search,
  Settings,
  X,
} from 'lucide-react';
import { auth } from './lib/firebase';
import {
  createStandaloneActionItem,
  deleteActionItem,
  deleteAllUserData,
  deleteMeetingAndItems,
  ensureUserProfile,
  importBackupRecords,
  listUserActionItems,
  listUserMeetings,
  saveMeetingWithActionItems,
  updateActionItem,
  updateUserProfile,
} from './lib/firestoreService';
import {
  clearAllLocalData,
  createLocalActionItem,
  deleteLocalActionItem,
  deleteLocalMeetingAndItems,
  getLocalProfile,
  importLocalBackup,
  listLocalActionItems,
  listLocalMeetings,
  LOCAL_UID,
  saveLocalMeetingWithItems,
  updateLocalActionItem,
  updateLocalProfile,
} from './lib/localStore';
import { fetchServerHealth } from './lib/aiClient';
import { buildBackupPayload } from './lib/exportUtils';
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
import { AuthModal } from './components/AuthModal';
import { LandingPage } from './pages/LandingPage';
import { DashboardPage } from './pages/DashboardPage';
import { CapturePage } from './pages/CapturePage';
import { LibraryPage } from './pages/LibraryPage';
import { MeetingDetailPage } from './pages/MeetingDetailPage';
import { TasksPage } from './pages/TasksPage';
import { MemorySearchPage } from './pages/MemorySearchPage';
import { ExportsPage } from './pages/ExportsPage';
import { SettingsPage } from './pages/SettingsPage';

const LOCAL_MODE_FLAG = 'smartrecap_use_local_mode';

const NAV_ITEMS: Array<{ id: AppPage; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'capture', label: 'Create Meeting', icon: FileText },
  { id: 'library', label: 'Meeting Memory', icon: FolderOpen },
  { id: 'tasks', label: 'Action Items', icon: CheckSquare },
  { id: 'search', label: 'Ask SmartRecap', icon: Search },
  { id: 'exports', label: 'Reports & Export', icon: Download },
  { id: 'settings', label: 'Settings & Privacy', icon: Settings },
];

function SmartRecapApp() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [useLocalMode, setUseLocalMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem(LOCAL_MODE_FLAG) === '1';
    } catch {
      return false;
    }
  });
  const [profile, setProfile] = useState<UserProfile | null>(null);

  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<'signin' | 'signup'>('signin');

  const [page, setPage] = useState<AppPage>('dashboard');
  const [selectedMeetingId, setSelectedMeetingId] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [meetings, setMeetings] = useState<MeetingRecord[]>([]);
  const [actionItems, setActionItems] = useState<ActionItemRecord[]>([]);
  const [dataLoading, setDataLoading] = useState(false);
  const [dataError, setDataError] = useState('');
  const [serverHealth, setServerHealth] = useState<ServerHealth | null>(null);
  const [verificationSent, setVerificationSent] = useState(false);
  const [localPendingCount, setLocalPendingCount] = useState(0);
  const [syncingLocal, setSyncingLocal] = useState(false);

  const workspaceMode: 'local' | 'cloud' = user ? 'cloud' : 'local';
  const activeUid = user ? user.uid : LOCAL_UID;

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (nextUser) {
        try {
          localStorage.removeItem(LOCAL_MODE_FLAG);
        } catch {
          // Ignore storage error
        }
        setUseLocalMode(false);
        setAuthModalOpen(false);
      }
    });
    return unsub;
  }, []);

  useEffect(() => {
    fetchServerHealth()
      .then((h) => setServerHealth(h))
      .catch(() => setServerHealth(null));
  }, []);

  const loadCloudData = useCallback(async (activeUser: User) => {
    setDataLoading(true);
    setDataError('');
    try {
      const [userProfile, userMeetings, userTasks] = await Promise.all([
        ensureUserProfile(activeUser),
        listUserMeetings(activeUser.uid),
        listUserActionItems(activeUser.uid),
      ]);
      setProfile(userProfile);
      setMeetings(userMeetings);
      setActionItems(userTasks);
      setLocalPendingCount(listLocalMeetings().length);
    } catch (err) {
      let friendly = err instanceof Error ? err.message : 'Unable to load workspace data.';
      try {
        const parsed = JSON.parse(friendly) as { error?: string };
        if (parsed.error) friendly = parsed.error;
      } catch {
        // Leave original message
      }
      setDataError(friendly);
    } finally {
      setDataLoading(false);
    }
  }, []);

  const loadLocalData = useCallback(() => {
    setDataLoading(false);
    setDataError('');
    setProfile(getLocalProfile());
    setMeetings(listLocalMeetings());
    setActionItems(listLocalActionItems());
    setLocalPendingCount(0);
  }, []);

  useEffect(() => {
    if (!authReady) return;
    if (user) {
      void loadCloudData(user);
    } else if (useLocalMode) {
      loadLocalData();
    }
  }, [authReady, user, useLocalMode, loadCloudData, loadLocalData]);

  const handleRefresh = useCallback(async () => {
    if (user) {
      await loadCloudData(user);
    } else {
      loadLocalData();
    }
  }, [user, loadCloudData, loadLocalData]);

  const handleEnterLocalWorkspace = () => {
    try {
      localStorage.setItem(LOCAL_MODE_FLAG, '1');
    } catch {
      // Ignore storage error
    }
    setUseLocalMode(true);
    setAuthModalOpen(false);
    loadLocalData();
  };

  const handleLeaveLocalWorkspace = () => {
    try {
      localStorage.removeItem(LOCAL_MODE_FLAG);
    } catch {
      // Ignore storage error
    }
    setUseLocalMode(false);
    setMeetings([]);
    setActionItems([]);
    setProfile(null);
    setPage('dashboard');
  };

  const handleSaveMeeting = useCallback(
    async (meeting: MeetingRecord, draftItems: ActionItemDraft[], existingItemIds: string[] = []) => {
      if (user) {
        await saveMeetingWithActionItems(user.uid, meeting, draftItems, existingItemIds);
      } else {
        saveLocalMeetingWithItems(meeting, draftItems, existingItemIds);
      }
    },
    [user]
  );

  const handleDeleteMeeting = useCallback(
    async (meetingId: string, linkedItemIds: string[]) => {
      if (user) {
        await deleteMeetingAndItems(user.uid, meetingId, linkedItemIds);
      } else {
        deleteLocalMeetingAndItems(meetingId, linkedItemIds);
      }
    },
    [user]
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
      if (user) {
        await createStandaloneActionItem(user.uid, item);
      } else {
        createLocalActionItem(item);
      }
    },
    [user]
  );

  const handleUpdateTask = useCallback(
    async (
      itemId: string,
      updates: Partial<Pick<ActionItemRecord, 'description' | 'assignee' | 'deadline' | 'priority' | 'status' | 'evidenceQuote'>>
    ) => {
      if (user) {
        await updateActionItem(user.uid, itemId, updates);
      } else {
        updateLocalActionItem(itemId, updates);
      }
    },
    [user]
  );

  const handleDeleteTask = useCallback(
    async (itemId: string) => {
      if (user) {
        await deleteActionItem(user.uid, itemId);
      } else {
        deleteLocalActionItem(itemId);
      }
    },
    [user]
  );

  const handleImportBackup = useCallback(
    async (backup: SmartRecapBackup) => {
      if (user) {
        return importBackupRecords(user.uid, backup);
      }
      return importLocalBackup(backup);
    },
    [user]
  );

  const handleUpdateProfile = useCallback(
    async (
      updates: Partial<Pick<UserProfile, 'displayName' | 'roleTitle' | 'organization' | 'aiConsentAcknowledged'>>
    ) => {
      if (user) {
        await updateUserProfile(user.uid, updates);
      } else {
        updateLocalProfile(updates);
      }
    },
    [user]
  );

  const handleDeleteAllData = useCallback(async () => {
    if (user) {
      await deleteAllUserData(user.uid);
      localStorage.removeItem(`smartrecap_draft_${user.uid}`);
      await signOut(auth);
    } else {
      clearAllLocalData();
      handleLeaveLocalWorkspace();
    }
  }, [user]);

  const handleSyncLocalToCloud = async () => {
    if (!user) return;
    const localM = listLocalMeetings();
    const localT = listLocalActionItems();
    if (localM.length === 0) return;
    setSyncingLocal(true);
    setDataError('');
    try {
      const payload = buildBackupPayload(localM, localT);
      await importBackupRecords(user.uid, payload);
      clearAllLocalData();
      setLocalPendingCount(0);
      await loadCloudData(user);
    } catch (err) {
      setDataError(err instanceof Error ? err.message : 'Unable to sync local records to cloud.');
    } finally {
      setSyncingLocal(false);
    }
  };

  const handleOpenMeeting = (meetingId: string) => {
    setSelectedMeetingId(meetingId);
    setPage('meeting-detail');
    setMobileMenuOpen(false);
  };

  const handleNavigate = (target: AppPage) => {
    setPage(target);
    setMobileMenuOpen(false);
  };

  const handleSignOut = async () => {
    if (user) {
      await signOut(auth);
    } else {
      handleLeaveLocalWorkspace();
    }
  };

  const handleResendVerification = async () => {
    if (!user) return;
    try {
      await sendEmailVerification(user);
      setVerificationSent(true);
    } catch {
      setDataError('Could not send verification email right now. Please try again shortly.');
    }
  };

  const handleReloadAuth = async () => {
    if (!user) return;
    await user.reload();
    setUser(auth.currentUser);
    if (auth.currentUser) {
      await loadCloudData(auth.currentUser);
    }
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#FAF9F7] flex items-center justify-center">
        <div className="flex items-center gap-2.5 text-sm text-slate-600">
          <Loader2 className="w-4 h-4 animate-spin text-[#5B42C6]" />
          <span>Loading SmartRecap...</span>
        </div>
      </div>
    );
  }

  if (!user && !useLocalMode) {
    return (
      <>
        <LandingPage
          onOpenAuth={(mode) => {
            setAuthModalMode(mode);
            setAuthModalOpen(true);
          }}
          onEnterLocal={handleEnterLocalWorkspace}
        />
        <AuthModal
          open={authModalOpen}
          initialMode={authModalMode}
          onClose={() => setAuthModalOpen(false)}
          onSuccess={() => setAuthModalOpen(false)}
          onEnterLocal={handleEnterLocalWorkspace}
        />
      </>
    );
  }

  const selectedMeeting = selectedMeetingId
    ? meetings.find((m) => m.id === selectedMeetingId) || null
    : null;
  const selectedMeetingTasks = selectedMeeting
    ? actionItems.filter((t) => t.meetingId === selectedMeeting.id)
    : [];

  const displayName =
    profile?.displayName || user?.displayName || user?.email || 'Personal Workspace';
  const accountSubtitle = user ? user.email : 'Local Browser Storage';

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

        <div className="p-4 border-t border-slate-800 space-y-3">
          <div className="px-2">
            <p className="text-xs font-medium text-white truncate">{displayName}</p>
            <p className="text-[11px] text-slate-400 truncate">{accountSubtitle}</p>
          </div>
          {!user && (
            <button
              type="button"
              onClick={() => {
                setAuthModalMode('signin');
                setAuthModalOpen(true);
              }}
              className="w-full px-3 py-2 text-xs font-medium text-white bg-[#5B42C6] rounded-lg hover:bg-[#4A33AC] transition-colors cursor-pointer"
            >
              Sign In for Cloud Sync
            </button>
          )}
          <button
            type="button"
            onClick={handleSignOut}
            className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-slate-300 hover:text-white hover:bg-[#1E293B] rounded-lg transition-colors cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            {user ? 'Sign Out' : 'Exit Workspace'}
          </button>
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
            <div className="p-4 border-t border-slate-800 space-y-2">
              {!user && (
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    setAuthModalMode('signin');
                    setAuthModalOpen(true);
                  }}
                  className="w-full px-3 py-2 text-xs font-medium text-white bg-[#5B42C6] rounded-lg cursor-pointer"
                >
                  Sign In for Cloud Sync
                </button>
              )}
              <button
                type="button"
                onClick={handleSignOut}
                className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-slate-300 hover:text-white cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                {user ? 'Sign Out' : 'Exit Workspace'}
              </button>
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
          {user && !user.emailVerified && (
            <div className="mb-6 p-4 bg-amber-50 border border-amber-200 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-amber-900">
              <div className="flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <span>
                  Please verify your email address ({user.email}) before saving meeting records. Google Sign-In accounts are verified automatically.
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleResendVerification}
                  className="px-3 py-1.5 bg-white border border-amber-300 rounded-lg font-medium hover:bg-amber-100 cursor-pointer"
                >
                  {verificationSent ? 'Email Sent' : 'Resend Email'}
                </button>
                <button
                  type="button"
                  onClick={handleReloadAuth}
                  className="px-3 py-1.5 bg-amber-900 text-white rounded-lg font-medium cursor-pointer"
                >
                  I&apos;ve Verified
                </button>
              </div>
            </div>
          )}

          {user && localPendingCount > 0 && (
            <div className="mb-6 p-4 bg-indigo-50 border border-indigo-200 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-indigo-900">
              <div className="flex items-start gap-2.5">
                <CloudUpload className="w-4 h-4 text-[#5B42C6] shrink-0 mt-0.5" />
                <span>
                  You have <strong>{localPendingCount}</strong> meeting(s) saved in your Local Browser Workspace. Sync them into your private cloud account?
                </span>
              </div>
              <button
                type="button"
                disabled={syncingLocal}
                onClick={handleSyncLocalToCloud}
                className="px-3.5 py-1.5 text-xs font-medium text-white bg-[#5B42C6] rounded-lg hover:bg-[#4A33AC] disabled:opacity-60 cursor-pointer whitespace-nowrap shrink-0"
              >
                {syncingLocal ? 'Syncing...' : 'Sync to Cloud'}
              </button>
            </div>
          )}

          {dataError && (
            <div className="mb-6 p-4 bg-red-50 border border-red-200 rounded-xl flex items-start gap-2.5 text-xs text-red-800">
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
              <span className="break-words">{dataError}</span>
            </div>
          )}

          {page === 'dashboard' && (
            <DashboardPage
              meetings={meetings}
              actionItems={actionItems}
              loading={dataLoading}
              onCaptureNew={() => handleNavigate('capture')}
              onOpenMeeting={handleOpenMeeting}
              onGoToTasks={() => handleNavigate('tasks')}
              onGoToLibrary={() => handleNavigate('library')}
            />
          )}

          {page === 'capture' && (
            <CapturePage
              uid={activeUid}
              workspaceMode={workspaceMode}
              emailVerified={user ? user.emailVerified : true}
              serverHealth={serverHealth}
              onSaveMeeting={(record, draftItems) => handleSaveMeeting(record, draftItems, [])}
              onSaved={async (newMeetingId) => {
                await handleRefresh();
                setSelectedMeetingId(newMeetingId);
                setPage('meeting-detail');
              }}
              onOpenAuth={() => {
                setAuthModalMode('signin');
                setAuthModalOpen(true);
              }}
            />
          )}

          {page === 'library' && (
            <LibraryPage
              meetings={meetings}
              actionItems={actionItems}
              loading={dataLoading}
              onOpenMeeting={handleOpenMeeting}
              onCaptureNew={() => handleNavigate('capture')}
            />
          )}

          {page === 'meeting-detail' && selectedMeeting && (
            <MeetingDetailPage
              workspaceMode={workspaceMode}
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
                Return to Library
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
              workspaceMode={workspaceMode}
              meetings={meetings}
              actionItems={actionItems}
              onOpenMeeting={handleOpenMeeting}
              onOpenAuth={() => {
                setAuthModalMode('signin');
                setAuthModalOpen(true);
              }}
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

          {page === 'settings' && profile && (
            <SettingsPage
              workspaceMode={workspaceMode}
              profile={profile}
              meetings={meetings}
              actionItems={actionItems}
              serverHealth={serverHealth}
              onUpdateProfile={handleUpdateProfile}
              onDeleteMeeting={handleDeleteMeeting}
              onDeleteAllData={handleDeleteAllData}
              onRefresh={handleRefresh}
              onOpenAuth={() => {
                setAuthModalMode('signin');
                setAuthModalOpen(true);
              }}
            />
          )}
        </main>
      </div>

      <AuthModal
        open={authModalOpen}
        initialMode={authModalMode}
        onClose={() => setAuthModalOpen(false)}
        onSuccess={() => setAuthModalOpen(false)}
        onEnterLocal={handleEnterLocalWorkspace}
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
