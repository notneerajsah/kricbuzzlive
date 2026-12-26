import { useEffect, useState, type FormEvent } from 'react';
import { X, AlertCircle, Info } from 'lucide-react';
import { api, ApiError, setStoredToken } from '../api';
import type { OAuthProviderInfo, User } from '../types';

interface AuthModalProps {
  open: boolean;
  initialError?: string | null;
  onClose: () => void;
  onSuccess: (user: User) => void;
}

function GoogleIcon() {
  return (
    <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47a5.54 5.54 0 0 1-2.4 3.64v3h3.86c2.26-2.08 3.56-5.15 3.56-8.88Z" />
      <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09A12 12 0 0 0 12 24Z" />
      <path fill="#FBBC05" d="M5.27 14.29A7.18 7.18 0 0 1 4.9 12c0-.8.14-1.57.37-2.29V6.62H1.29A12 12 0 0 0 0 12c0 1.94.46 3.77 1.29 5.38l3.98-3.09Z" />
      <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96Z" />
    </svg>
  );
}

const DEFAULT_PROVIDERS: OAuthProviderInfo[] = [
  { id: 'google', name: 'Google', enabled: false, envKeys: ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'] },
];

export function AuthModal({ open, initialError, onClose, onSuccess }: AuthModalProps) {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(initialError || null);
  const [notice, setNotice] = useState<string | null>(null);
  const [providers, setProviders] = useState<OAuthProviderInfo[]>(DEFAULT_PROVIDERS);

  useEffect(() => {
    if (initialError) setError(initialError);
  }, [initialError]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    api
      .getAuthProviders()
      .then((res) => {
        if (active && Array.isArray(res.providers)) setProviders(res.providers);
      })
      .catch(() => undefined);

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      active = false;
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  if (!open) return null;

  const handleSocialClick = (provider: OAuthProviderInfo) => {
    setError(null);
    setNotice(null);
    if (!provider.enabled) {
      setNotice(
        `${provider.name} OAuth is wired and ready — add ${provider.envKeys[0]} and ${provider.envKeys[1]} in your server environment variables to activate it.`
      );
      return;
    }
    window.location.assign(`/api/auth/oauth/${provider.id}`);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      const res =
        mode === 'login'
          ? await api.login({ email, password })
          : await api.signup({ name, email, password });
      setStoredToken(res.token);
      onSuccess(res.user);
      onClose();
      setName('');
      setEmail('');
      setPassword('');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Authentication failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="stadium-card w-full max-w-md rounded-2xl p-6 relative my-auto">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close sign in dialog"
          className="absolute right-4 top-4 rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="mb-4">
          <h2 id="auth-modal-title" className="text-lg font-extrabold text-white">
            {mode === 'login' ? 'Welcome back to Krikbuzz' : 'Join the stadium'}
          </h2>
          <p className="mt-1 text-xs text-slate-400">
            Predict every over, climb the live leaderboard, and chat with fans.
          </p>
        </div>

        {/* Google OAuth Button */}
        <div className="space-y-2 mb-4">
          {providers.filter((p) => p.id === 'google').map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => handleSocialClick(p)}
              className={`w-full flex items-center justify-center gap-2.5 rounded-xl border border-slate-300/20 bg-white px-3 py-2.5 text-xs sm:text-sm font-semibold text-slate-900 hover:bg-slate-100 transition cursor-pointer ${
                !p.enabled ? 'opacity-80' : ''
              }`}
            >
              <GoogleIcon />
              <span>Continue with {p.name}</span>
              {!p.enabled && (
                <span className="ml-auto rounded bg-slate-900/20 border border-current/20 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider opacity-75">
                  Setup
                </span>
              )}
            </button>
          ))}
        </div>

        {notice && (
          <div className="mb-4 flex items-start gap-2 rounded-lg border border-sky-500/35 bg-sky-500/10 px-3 py-2 text-[11px] text-sky-200" role="status">
            <Info className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{notice}</span>
          </div>
        )}

        {/* Divider */}
        <div className="relative my-4 flex items-center">
          <div className="flex-grow border-t border-slate-800" />
          <span className="mx-3 shrink-0 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            or continue with email
          </span>
          <div className="flex-grow border-t border-slate-800" />
        </div>

        <div className="mb-4 grid grid-cols-2 rounded-xl border border-slate-800 bg-slate-950/80 p-1">
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setError(null);
              setNotice(null);
            }}
            className={`rounded-lg py-1.5 text-xs font-semibold transition cursor-pointer ${
              mode === 'login' ? 'bg-emerald-500 text-slate-950' : 'text-slate-400 hover:text-white'
            }`}
          >
            Log in
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('signup');
              setError(null);
              setNotice(null);
            }}
            className={`rounded-lg py-1.5 text-xs font-semibold transition cursor-pointer ${
              mode === 'signup' ? 'bg-emerald-500 text-slate-950' : 'text-slate-400 hover:text-white'
            }`}
          >
            Sign up
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3">
          {mode === 'signup' && (
            <div>
              <label htmlFor="auth-name" className="block text-xs font-medium text-slate-300 mb-1">
                Display name
              </label>
              <input
                id="auth-name"
                type="text"
                required
                minLength={2}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Aarav"
                className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white placeholder:text-slate-400 focus:border-emerald-500"
              />
            </div>
          )}

          <div>
            <label htmlFor="auth-email" className="block text-xs font-medium text-slate-300 mb-1">
              Email
            </label>
            <input
              id="auth-email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white placeholder:text-slate-400 focus:border-emerald-500"
            />
          </div>

          <div>
            <label htmlFor="auth-password" className="block text-xs font-medium text-slate-300 mb-1">
              Password
            </label>
            <input
              id="auth-password"
              type="password"
              required
              minLength={6}
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="At least 6 characters"
              className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white placeholder:text-slate-400 focus:border-emerald-500"
            />
          </div>

          {error && (
            <div className="flex items-center gap-2 rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-200" role="alert">
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-xl bg-emerald-500 py-2.5 text-sm font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-50 transition cursor-pointer mt-2"
          >
            {loading ? 'Please wait...' : mode === 'login' ? 'Log in' : 'Create fan account'}
          </button>
        </form>
      </div>
    </div>
  );
}
