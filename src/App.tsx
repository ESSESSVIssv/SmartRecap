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
  Download,
  FolderOpen,
  LayoutDashboard,
  Loader2,
  LogOut,
  Menu,
  Mic,
  Search,
  Settings,
  X,
} from 'lucide-react';
import { auth } from './lib/firebase';
import {
  ensureUserProfile,
  listUserActionItems,
  listUserMeetings,
} from './lib/firestoreService';
import { fetchServerHealth } from './lib/aiClient';
import type {
  ActionItemRecord,
  AppPage,
  MeetingRecord,
  ServerHealth,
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

const NAV_ITEMS: Array<{ id: AppPage; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'capture', label: 'Capture Meeting', icon: Mic },
  { id: 'library', label: 'Meeting Library', icon: FolderOpen },
  { id: 'tasks', label: 'Action Items', icon: CheckSquare },
  { id: 'search', label: 'Memory Search', icon: Search },
  { id: 'exports', label: 'Reports & Export', icon: Download },
  { id: 'settings', label: 'Settings & Privacy', icon: Settings },
];

function SmartRecapApp() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);

  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<'signin' | 'signup'>('signup');

  const [page, setPage] = useState<AppPage>('dashboard');
  const [selectedMeetingId, setSelectedMeetingId] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [meetings, setMeetings] = useState<MeetingRecord[]>([]);
  const [actionItems, setActionItems] = useState<ActionItemRecord[]>([]);
  const [dataLoading, setDataLoading] = useState(false);
  const [dataError, setDataError] = useState('');
  const [serverHealth, setServerHealth] = useState<ServerHealth | null>(null);
  const [verificationSent, setVerificationSent] = useState(false);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (!nextUser) {
        setProfile(null);
        setMeetings([]);
        setActionItems([]);
        setSelectedMeetingId(null);
        setPage('dashboard');
      }
    });
    return unsub;
  }, []);

  useEffect(() => {
    fetchServerHealth()
      .then((h) => setServerHealth(h))
      .catch(() => setServerHealth(null));
  }, []);

  const loadWorkspaceData = useCallback(async (activeUser: User) => {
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

  useEffect(() => {
    if (authReady && user) {
      void loadWorkspaceData(user);
    }
  }, [authReady, user, loadWorkspaceData]);

  const handleRefresh = useCallback(async () => {
    if (user) {
      await loadWorkspaceData(user);
    }
  }, [user, loadWorkspaceData]);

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
    await signOut(auth);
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
      await loadWorkspaceData(auth.currentUser);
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

  if (!user) {
    return (
      <>
        <LandingPage
          onOpenAuth={(mode) => {
            setAuthModalMode(mode);
            setAuthModalOpen(true);
          }}
        />
        <AuthModal
          open={authModalOpen}
          initialMode={authModalMode}
          onClose={() => setAuthModalOpen(false)}
          onSuccess={() => setAuthModalOpen(false)}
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

  const displayName = profile?.displayName || user.displayName || user.email || 'Account';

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
            <p className="text-[11px] text-slate-400 truncate">{user.email}</p>
          </div>
          <button
            type="button"
            onClick={handleSignOut}
            className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-slate-300 hover:text-white hover:bg-[#1E293B] rounded-lg transition-colors cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            Sign Out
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
            <div className="p-4 border-t border-slate-800">
              <button
                type="button"
                onClick={handleSignOut}
                className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-slate-300 hover:text-white cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                Sign Out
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
            Capture
          </button>
        </header>

        <main className="flex-1 px-5 py-7 sm:px-8 sm:py-8 lg:px-10 max-w-7xl w-full mx-auto">
          {!user.emailVerified && (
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
              uid={user.uid}
              emailVerified={user.emailVerified}
              serverHealth={serverHealth}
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
              loading={dataLoading}
              onOpenMeeting={handleOpenMeeting}
              onCaptureNew={() => handleNavigate('capture')}
            />
          )}

          {page === 'meeting-detail' && selectedMeeting && (
            <MeetingDetailPage
              uid={user.uid}
              meeting={selectedMeeting}
              actionItems={selectedMeetingTasks}
              onBack={() => handleNavigate('library')}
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
              uid={user.uid}
              meetings={meetings}
              actionItems={actionItems}
              onRefresh={handleRefresh}
              onOpenMeeting={handleOpenMeeting}
            />
          )}

          {page === 'search' && (
            <MemorySearchPage
              meetings={meetings}
              actionItems={actionItems}
              onOpenMeeting={handleOpenMeeting}
            />
          )}

          {page === 'exports' && (
            <ExportsPage
              uid={user.uid}
              meetings={meetings}
              actionItems={actionItems}
              onImported={handleRefresh}
            />
          )}

          {page === 'settings' && profile && (
            <SettingsPage
              profile={profile}
              meetings={meetings}
              actionItems={actionItems}
              serverHealth={serverHealth}
              onRefresh={handleRefresh}
            />
          )}
        </main>
      </div>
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
