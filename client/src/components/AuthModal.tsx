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

function FacebookIcon() {
  return (
    <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#1877F2"
        d="M24 12.07C24 5.4 18.63 0 12 0S0 5.4 0 12.07C0 18.1 4.39 23.1 10.13 24v-8.44H7.08v-3.49h3.05V9.41c0-3.02 1.79-4.69 4.53-4.69 1.31 0 2.68.24 2.68.24v2.97h-1.51c-1.49 0-1.95.93-1.95 1.89v2.25h3.32l-.53 3.49h-2.79V24C19.61 23.1 24 18.1 24 12.07Z"
      />
    </svg>
  );
}

function GitHubIcon() {
  return (
    <svg className="h-4 w-4 shrink-0 text-slate-100" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.58.11.79-.25.79-.55v-2.16c-3.2.7-3.87-1.36-3.87-1.36-.52-1.33-1.28-1.69-1.28-1.69-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.7 1.26 3.36.96.1-.75.4-1.26.73-1.55-2.55-.29-5.23-1.28-5.23-5.68 0-1.26.45-2.28 1.18-3.09-.12-.29-.51-1.46.11-3.05 0 0 .97-.31 3.17 1.18a10.95 10.95 0 0 1 5.77 0c2.2-1.49 3.17-1.18 3.17-1.18.62 1.59.23 2.76.11 3.05.74.81 1.18 1.83 1.18 3.09 0 4.41-2.69 5.38-5.25 5.67.41.36.78 1.06.78 2.13v3.16c0 .3.21.67.8.55A11.51 11.51 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z" />
    </svg>
  );
}

const DEFAULT_PROVIDERS: OAuthProviderInfo[] = [
  { id: 'google', name: 'Google', enabled: false, envKeys: ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'] },
  { id: 'facebook', name: 'Facebook', enabled: false, envKeys: ['FACEBOOK_APP_ID', 'FACEBOOK_APP_SECRET'] },
  { id: 'github', name: 'GitHub', enabled: false, envKeys: ['GITHUB_CLIENT_ID', 'GITHUB_CLIENT_SECRET'] },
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

  const iconFor = (id: OAuthProviderInfo['id']) => {
    if (id === 'google') return <GoogleIcon />;
    if (id === 'facebook') return <FacebookIcon />;
    return <GitHubIcon />;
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

        {/* Social OAuth Buttons */}
        <div className="space-y-2 mb-4">
          {providers.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => handleSocialClick(p)}
              className={`w-full flex items-center justify-center gap-2.5 rounded-xl border px-3 py-2.5 text-xs sm:text-sm font-semibold transition cursor-pointer ${
                p.id === 'google'
                  ? 'border-slate-300/20 bg-white text-slate-900 hover:bg-slate-100'
                  : p.id === 'facebook'
                    ? 'border-[#1877F2]/40 bg-[#1877F2]/15 text-slate-100 hover:bg-[#1877F2]/25'
                    : 'border-slate-700 bg-slate-800/90 text-slate-100 hover:bg-slate-700/90'
              } ${!p.enabled ? 'opacity-80' : ''}`}
            >
              {iconFor(p.id)}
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
