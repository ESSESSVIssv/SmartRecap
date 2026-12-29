import { useState, type FormEvent } from 'react';
import { AlertCircle, Loader2, LogIn, UserPlus } from 'lucide-react';

interface LoginPageProps {
  storageMode: 'cloud' | 'local';
  hasExistingMeetings: boolean;
  bootstrapError?: string;
  onRetryBootstrap?: () => Promise<void> | void;
  onLogin: (input: { email: string; password: string }) => Promise<void>;
  onRegister: (input: { email: string; password: string; displayName: string }) => Promise<void>;
}

export function LoginPage({
  storageMode,
  hasExistingMeetings,
  bootstrapError,
  onRetryBootstrap,
  onLogin,
  onRegister,
}: LoginPageProps) {
  const [tab, setTab] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      if (tab === 'login') {
        await onLogin({ email: email.trim(), password });
      } else {
        await onRegister({
          email: email.trim(),
          password,
          displayName: displayName.trim(),
        });
      }
      setEmail('');
      setPassword('');
      setDisplayName('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#FAF9F7] text-[#0F172A] flex flex-col lg:flex-row">
      {/* Desktop Brand Column */}
      <aside className="hidden lg:flex lg:w-[44%] xl:w-[42%] bg-[#0F172A] text-slate-200 flex-col justify-between p-12 border-r border-slate-800 shrink-0">
        <div>
          <span className="font-display text-xl font-bold tracking-tight text-white">
            SmartRecap
          </span>
        </div>

        <div className="max-w-md space-y-8">
          <div className="space-y-3">
            <h1 className="font-display text-3xl xl:text-4xl font-semibold tracking-tight text-white leading-tight">
              Your meetings. Your decisions. Your memory.
            </h1>
            <p className="text-sm text-slate-300 leading-relaxed">
              Capture raw notes, keep every decision tied to what was actually discussed, and find past commitments in seconds.
            </p>
          </div>

          <div className="divide-y divide-slate-800 border-t border-b border-slate-800 text-sm text-slate-300">
            <div className="py-3.5">
              Structured summaries organized from pasted notes
            </div>
            <div className="py-3.5">
              Decisions, owners, and deadlines in one searchable record
            </div>
            <div className="py-3.5">
              Private account workspace with export and full delete control
            </div>
          </div>
        </div>

        <p className="text-xs text-slate-400">
          SmartRecap · Text-first meeting memory
        </p>
      </aside>

      {/* Login Form Column */}
      <main className="flex-1 flex flex-col items-center justify-center px-5 py-10 sm:px-8">
        {/* Mobile Brand Header */}
        <div className="lg:hidden mb-8 text-center max-w-sm">
          <p className="font-display text-2xl font-bold tracking-tight text-[#0F172A]">
            SmartRecap
          </p>
          <p className="text-xs text-slate-600 mt-1.5">
            Your meetings. Your decisions. Your memory.
          </p>
        </div>

        <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200">
            <h2 className="text-base font-semibold text-[#0F172A]">
              {tab === 'login' ? 'Sign in to SmartRecap' : 'Create your SmartRecap account'}
            </h2>
          </div>

          <div className="px-6 pt-4">
            <div
              className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg text-xs font-medium"
              role="tablist"
              aria-label="Account access mode"
            >
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'login'}
                onClick={() => {
                  setTab('login');
                  setError('');
                }}
                className={`py-2 rounded-md transition-colors cursor-pointer ${
                  tab === 'login'
                    ? 'bg-white text-[#0F172A] shadow-sm'
                    : 'text-slate-600 hover:text-[#0F172A]'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'register'}
                onClick={() => {
                  setTab('register');
                  setError('');
                }}
                className={`py-2 rounded-md transition-colors cursor-pointer ${
                  tab === 'register'
                    ? 'bg-white text-[#0F172A] shadow-sm'
                    : 'text-slate-600 hover:text-[#0F172A]'
                }`}
              >
                Create Account
              </button>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="px-6 py-5 space-y-4">
            {bootstrapError && (
              <div className="flex items-start justify-between gap-2 p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800">
                <div className="flex items-start gap-2 min-w-0">
                  <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                  <span className="break-words">{bootstrapError}</span>
                </div>
                {onRetryBootstrap && (
                  <button
                    type="button"
                    onClick={onRetryBootstrap}
                    className="px-2.5 py-1 text-[11px] font-medium bg-white border border-red-300 text-red-800 rounded-md hover:bg-red-100 cursor-pointer shrink-0"
                  >
                    Retry
                  </button>
                )}
              </div>
            )}

            {error && (
              <div className="flex items-start gap-2 p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800">
                <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            {tab === 'register' && (
              <div>
                <label htmlFor="login-name" className="block text-xs font-medium text-slate-700 mb-1">
                  Display name (optional)
                </label>
                <input
                  id="login-name"
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="e.g., Alex Morgan"
                  className="w-full px-3 py-2.5 text-sm text-slate-900 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#5B42C6]/25 focus:border-[#5B42C6]"
                />
              </div>
            )}

            <div>
              <label htmlFor="login-email" className="block text-xs font-medium text-slate-700 mb-1">
                Email or username
              </label>
              <input
                id="login-email"
                type="text"
                required
                autoComplete="username"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@example.com"
                className="w-full px-3 py-2.5 text-sm text-slate-900 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#5B42C6]/25 focus:border-[#5B42C6]"
              />
            </div>

            <div>
              <label htmlFor="login-password" className="block text-xs font-medium text-slate-700 mb-1">
                Password
              </label>
              <input
                id="login-password"
                type="password"
                required
                minLength={tab === 'register' ? 8 : 1}
                autoComplete={tab === 'login' ? 'current-password' : 'new-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={tab === 'register' ? 'At least 8 characters' : 'Enter your password'}
                className="w-full px-3 py-2.5 text-sm text-slate-900 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#5B42C6]/25 focus:border-[#5B42C6]"
              />
            </div>

            {tab === 'register' && hasExistingMeetings && (
              <p className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg p-3">
                Your existing meetings and action items will stay right in this new account—nothing is lost.
              </p>
            )}

            <p className="text-[11px] text-slate-500 leading-relaxed">
              {storageMode === 'cloud'
                ? 'Your account keeps your workspace private across sessions in cloud storage. You can log out anytime.'
                : 'Your account keeps your workspace private in this browser with encrypted password protection. You can log out anytime.'}
            </p>

            <button
              type="submit"
              disabled={submitting}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-[#5B42C6] rounded-lg hover:bg-[#4A33AC] disabled:opacity-60 transition-colors cursor-pointer"
            >
              {submitting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : tab === 'login' ? (
                <LogIn className="w-4 h-4" />
              ) : (
                <UserPlus className="w-4 h-4" />
              )}
              {tab === 'login' ? 'Sign In' : 'Create Account'}
            </button>
          </form>
        </div>
      </main>
    </div>
  );
}
