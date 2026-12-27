import { useEffect, useState, type FormEvent } from 'react';
import {
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  updateProfile,
} from 'firebase/auth';
import { AlertCircle, Check, CheckCircle2, Copy, ExternalLink, Loader2, X } from 'lucide-react';
import { activeFirebaseProjectId, auth } from '../lib/firebase';

interface AuthModalProps {
  open: boolean;
  initialMode: 'signin' | 'signup';
  onClose: () => void;
  onSuccess: () => void;
  onEnterLocal: () => void;
}

function mapFirebaseAuthError(err: unknown): { code: string; message: string } {
  const code = (err as { code?: string })?.code || '';
  switch (code) {
    case 'auth/popup-closed-by-user':
      return { code, message: 'Sign-in popup was closed before completing. Please try again.' };
    case 'auth/popup-blocked':
      return { code, message: 'Your browser blocked the sign-in popup. Please allow popups for this site and try again.' };
    case 'auth/invalid-email':
      return { code, message: 'Please enter a valid email address.' };
    case 'auth/missing-password':
      return { code, message: 'Please enter your password.' };
    case 'auth/weak-password':
      return { code, message: 'Password must be at least 6 characters long.' };
    case 'auth/email-already-in-use':
      return {
        code,
        message:
          'An account with this email already exists. Switch to Sign In below—or click Continue with Google if you originally used Google.',
      };
    case 'auth/account-exists-with-different-credential':
      return {
        code,
        message:
          'This email is already linked to a different sign-in method. Please use Continue with Google or reset your password.',
      };
    case 'auth/invalid-credential':
    case 'auth/user-not-found':
    case 'auth/wrong-password':
      return {
        code,
        message: 'Incorrect email or password. If you created your account with Google, click Continue with Google above.',
      };
    case 'auth/operation-not-allowed':
      return {
        code,
        message:
          'Email/password sign-in is not yet enabled in Firebase Console (Authentication → Sign-in method). Please use Continue with Google for instant access.',
      };
    case 'auth/too-many-requests':
      return { code, message: 'Too many attempts. Please wait a moment before trying again.' };
    case 'auth/unauthorized-domain': {
      const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
      return {
        code,
        message: `This domain (${host}) is not authorized for sign-in yet. Open Firebase Console → Authentication → Settings → Authorized domains and add "${host}".`,
      };
    }
    default:
      return { code, message: err instanceof Error ? err.message : 'Authentication failed. Please try again.' };
  }
}

export function AuthModal({ open, initialMode, onClose, onSuccess, onEnterLocal }: AuthModalProps) {
  const [mode, setMode] = useState<'signin' | 'signup'>(initialMode);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [errorCode, setErrorCode] = useState('');
  const [notice, setNotice] = useState('');
  const [copiedDomain, setCopiedDomain] = useState(false);

  const currentHost = typeof window !== 'undefined' ? window.location.hostname : '';
  const consoleAuthUrl = activeFirebaseProjectId
    ? `https://console.firebase.google.com/project/${activeFirebaseProjectId}/authentication/settings`
    : 'https://console.firebase.google.com/';

  // Keep modal mode synced with the button clicked (Sign In vs Get Started)
  useEffect(() => {
    if (open) {
      setMode(initialMode);
      setError('');
      setErrorCode('');
      setNotice('');
      setCopiedDomain(false);
    }
  }, [open, initialMode]);

  const handleCopyDomain = async () => {
    if (!currentHost || typeof navigator === 'undefined' || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(currentHost);
      setCopiedDomain(true);
      setTimeout(() => setCopiedDomain(false), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  if (!open) return null;

  const switchMode = (nextMode: 'signin' | 'signup') => {
    setMode(nextMode);
    setError('');
    setErrorCode('');
    setNotice('');
  };

  const handleGoogleSignIn = async () => {
    setError('');
    setErrorCode('');
    setNotice('');
    setLoading(true);
    try {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      await signInWithPopup(auth, provider);
      onSuccess();
    } catch (err) {
      const mapped = mapFirebaseAuthError(err);
      setErrorCode(mapped.code);
      setError(mapped.message);
    } finally {
      setLoading(false);
    }
  };

  const handlePasswordReset = async () => {
    setError('');
    setErrorCode('');
    setNotice('');
    const cleanEmail = email.trim();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setError('Enter your email address above first, then click Forgot password.');
      return;
    }
    setLoading(true);
    try {
      await sendPasswordResetEmail(auth, cleanEmail);
      setNotice(
        `Password reset link sent to ${cleanEmail}. Check your inbox (or spam folder). If you signed up with Google, use Continue with Google instead.`
      );
    } catch (err) {
      const mapped = mapFirebaseAuthError(err);
      setErrorCode(mapped.code);
      setError(mapped.message);
    } finally {
      setLoading(false);
    }
  };

  const handleEmailSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setErrorCode('');
    setNotice('');

    const cleanEmail = email.trim();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setError('Please enter a valid email address.');
      return;
    }
    if (password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }
    if (mode === 'signup' && name.trim().length < 2) {
      setError('Please enter your name (at least 2 characters).');
      return;
    }

    setLoading(true);
    try {
      if (mode === 'signup') {
        const cred = await createUserWithEmailAndPassword(auth, cleanEmail, password);
        await updateProfile(cred.user, { displayName: name.trim() });
        await sendEmailVerification(cred.user);
        setNotice(
          'Account created! A verification email was sent—please verify your email before saving records, or use Google Sign-In.'
        );
      } else {
        await signInWithEmailAndPassword(auth, cleanEmail, password);
        onSuccess();
      }
    } catch (err) {
      const mapped = mapFirebaseAuthError(err);
      setErrorCode(mapped.code);
      setError(mapped.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
    >
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl shadow-lg overflow-hidden">
        <div className="flex items-start justify-between px-6 py-5 border-b border-slate-200">
          <div>
            <h2 id="auth-modal-title" className="text-lg font-semibold text-[#0F172A]">
              {mode === 'signup' ? 'Create your SmartRecap account' : 'Sign in to SmartRecap'}
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              Your meeting records stay isolated to your private workspace.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sign in dialog"
            className="p-1 text-slate-400 hover:text-slate-700 rounded-md cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {error && (
            <div className="p-3 text-xs text-red-800 bg-red-50 border border-red-200 rounded-lg space-y-2.5">
              <div className="flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
                <span>{error}</span>
              </div>
              {errorCode === 'auth/email-already-in-use' && (
                <div className="flex flex-wrap items-center gap-2 pl-6">
                  <button
                    type="button"
                    onClick={() => switchMode('signin')}
                    className="px-2.5 py-1 text-xs font-medium text-white bg-[#0F172A] rounded-md hover:bg-[#1E293B] cursor-pointer"
                  >
                    Switch to Sign In
                  </button>
                  <button
                    type="button"
                    onClick={handlePasswordReset}
                    className="px-2.5 py-1 text-xs font-medium text-red-800 bg-white border border-red-200 rounded-md hover:bg-red-100 cursor-pointer"
                  >
                    Reset Password
                  </button>
                </div>
              )}
              {errorCode === 'auth/unauthorized-domain' && (
                <div className="space-y-2.5 pl-6">
                  <button
                    type="button"
                    onClick={onEnterLocal}
                    className="w-full px-3 py-2 text-xs font-medium text-white bg-[#5B42C6] rounded-md hover:bg-[#4A33AC] cursor-pointer"
                  >
                    Continue in Local Workspace Now (No Sign-In Needed)
                  </button>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleCopyDomain}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-red-900 bg-white border border-red-200 rounded-md hover:bg-red-100 cursor-pointer"
                    >
                      {copiedDomain ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                      {copiedDomain ? 'Copied' : `Copy ${currentHost}`}
                    </button>
                    <a
                      href={consoleAuthUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-white bg-[#0F172A] rounded-md hover:bg-[#1E293B]"
                    >
                      Open Firebase Settings
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                  <p className="text-[11px] text-red-700 leading-relaxed">
                    Google Sign-In is blocked by Firebase until <span className="font-mono font-medium">{currentHost}</span> is added in project <span className="font-mono font-medium">{activeFirebaseProjectId}</span> (no <span className="font-mono">https://</span>).
                  </p>
                </div>
              )}
            </div>
          )}

          {notice && (
            <div className="flex items-start gap-2.5 p-3 text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
              <span>{notice}</span>
            </div>
          )}

          <button
            type="button"
            onClick={handleGoogleSignIn}
            disabled={loading}
            className="w-full flex items-center justify-center gap-2.5 px-4 py-2.5 text-sm font-medium text-[#0F172A] bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-60 transition-colors cursor-pointer"
          >
            {loading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#4285F4"
                  d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                />
                <path
                  fill="#34A853"
                  d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                />
                <path
                  fill="#EA4335"
                  d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                />
              </svg>
            )}
            Continue with Google
          </button>

          <div className="relative flex items-center">
            <div className="flex-grow border-t border-slate-200" />
            <span className="px-3 text-xs text-slate-400">or with email</span>
            <div className="flex-grow border-t border-slate-200" />
          </div>

          <form onSubmit={handleEmailSubmit} className="space-y-3.5" noValidate>
            {mode === 'signup' && (
              <div>
                <label htmlFor="auth-name" className="block text-xs font-medium text-slate-700 mb-1">
                  Full name
                </label>
                <input
                  id="auth-name"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Alex Rivera"
                  autoComplete="name"
                  className="w-full px-3 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#5B42C6]/30 focus:border-[#5B42C6]"
                />
              </div>
            )}
            <div>
              <label htmlFor="auth-email" className="block text-xs font-medium text-slate-700 mb-1">
                Email address
              </label>
              <input
                id="auth-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@company.com"
                autoComplete="email"
                className="w-full px-3 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#5B42C6]/30 focus:border-[#5B42C6]"
              />
            </div>
            <div>
              <div className="flex items-center justify-between mb-1">
                <label htmlFor="auth-password" className="block text-xs font-medium text-slate-700">
                  Password
                </label>
                {mode === 'signin' && (
                  <button
                    type="button"
                    onClick={handlePasswordReset}
                    disabled={loading}
                    className="text-xs font-medium text-[#5B42C6] hover:underline cursor-pointer"
                  >
                    Forgot password?
                  </button>
                )}
              </div>
              <input
                id="auth-password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 6 characters"
                autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                className="w-full px-3 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#5B42C6]/30 focus:border-[#5B42C6]"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-[#0F172A] rounded-lg hover:bg-[#1E293B] disabled:opacity-60 transition-colors cursor-pointer"
            >
              {loading && <Loader2 className="w-4 h-4 animate-spin" />}
              {mode === 'signup' ? 'Create Account' : 'Sign In'}
            </button>
          </form>

          <div className="pt-3 border-t border-slate-100 text-center space-y-2">
            <button
              type="button"
              onClick={onEnterLocal}
              className="w-full px-4 py-2 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-lg hover:bg-slate-100 cursor-pointer"
            >
              Use Local Workspace (Browser-Only, No Login)
            </button>
            <p className="text-xs text-slate-500">
              {mode === 'signup' ? (
                <>
                  Already have an account?{' '}
                  <button
                    type="button"
                    onClick={() => switchMode('signin')}
                    className="font-medium text-[#5B42C6] hover:underline cursor-pointer"
                  >
                    Sign In
                  </button>
                </>
              ) : (
                <>
                  New to SmartRecap?{' '}
                  <button
                    type="button"
                    onClick={() => switchMode('signup')}
                    className="font-medium text-[#5B42C6] hover:underline cursor-pointer"
                  >
                    Create Account
                  </button>
                </>
              )}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
