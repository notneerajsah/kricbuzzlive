import { useEffect, useRef, useState, type FormEvent } from 'react';
import { MessageSquare, Send, ShieldAlert, ShieldCheck } from 'lucide-react';
import { api, ApiError } from '../api';
import type { ChatMessage, User } from '../types';

interface ChatPanelProps {
  matchId: string;
  messages: ChatMessage[];
  user: User | null;
  onRequireAuth: () => void;
  className?: string;
}

export function ChatPanel({ matchId, messages, user, onRequireAuth, className = '' }: ChatPanelProps) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<{ text: string; blocked?: boolean } | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!user) {
      onRequireAuth();
      return;
    }
    const clean = text.trim();
    if (!clean) return;

    setSending(true);
    try {
      await api.sendChat(matchId, clean);
      setText('');
    } catch (err) {
      if (err instanceof ApiError) {
        setError({
          text: err.message,
          blocked: err.status === 422,
        });
      } else {
        setError({ text: 'Failed to send message.' });
      }
    } finally {
      setSending(false);
    }
  };

  return (
    <section
      className={`stadium-card flex flex-col rounded-2xl overflow-hidden ${className}`}
      aria-label="Live fan chat"
    >
      <div className="flex items-center justify-between border-b border-slate-800/80 px-4 py-3">
        <div className="flex items-center gap-2">
          <MessageSquare className="h-4 w-4 text-emerald-400" aria-hidden="true" />
          <h2 className="text-sm font-bold text-white">Fan Chat</h2>
        </div>
        <span className="inline-flex items-center gap-1 rounded-full bg-slate-800/90 px-2 py-0.5 text-[10px] font-medium text-slate-400" title="AI moderation active · 5 msgs / 10s">
          <ShieldCheck className="h-3 w-3 text-emerald-400" aria-hidden="true" />
          Moderated
        </span>
      </div>

      {/* Messages list */}
      <div className="flex-1 overflow-y-auto custom-scroll px-3 py-3 space-y-2.5 min-h-[260px] max-h-[420px]" aria-live="polite">
        {messages.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-12 text-center">
            <MessageSquare className="h-7 w-7 text-slate-700 mb-2" aria-hidden="true" />
            <p className="text-xs font-semibold text-slate-400">Chat is quiet right now</p>
            <p className="mt-0.5 text-[11px] text-slate-400">Cheer for your team to kick it off!</p>
          </div>
        ) : (
          messages.map((m) => {
            const isMine = user && m.userId === user.id;
            return (
              <div key={m.id} className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}>
                <div className="flex items-center gap-1.5 mb-0.5 px-1">
                  <span className={`text-[11px] font-bold ${m.userRole === 'admin' ? 'text-amber-400' : isMine ? 'text-emerald-300' : 'text-slate-300'}`}>
                    {m.userName}
                  </span>
                  {m.userRole === 'admin' && (
                    <span className="rounded bg-amber-500/20 px-1 text-[9px] font-bold uppercase text-amber-300">
                      Admin
                    </span>
                  )}
                  <span className="text-[10px] text-slate-400 tabular-nums">
                    {new Date(m.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>
                </div>
                <div
                  className={`max-w-[88%] rounded-2xl px-3 py-1.5 text-xs leading-relaxed break-words ${
                    isMine
                      ? 'rounded-tr-sm bg-emerald-500/20 text-emerald-50 border border-emerald-500/30'
                      : 'rounded-tl-sm bg-slate-800/90 text-slate-100 border border-slate-700/60'
                  }`}
                >
                  {m.text}
                </div>
              </div>
            );
          })
        )}
        <div ref={endRef} />
      </div>

      {/* Error / Moderation Feedback */}
      {error && (
        <div
          role="alert"
          className={`mx-3 mb-2 flex items-start gap-2 rounded-lg border px-2.5 py-2 text-[11px] ${
            error.blocked
              ? 'border-rose-500/40 bg-rose-500/15 text-rose-200'
              : 'border-amber-500/40 bg-amber-500/15 text-amber-200'
          }`}
        >
          <ShieldAlert className="h-3.5 w-3.5 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{error.text}</span>
        </div>
      )}

      {/* Composer */}
      <form onSubmit={handleSubmit} className="border-t border-slate-800/80 bg-slate-950/60 p-2.5 flex items-center gap-2">
        <label htmlFor={`chat-input-${matchId}`} className="sr-only">Send a chat message</label>
        <input
          id={`chat-input-${matchId}`}
          type="text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={300}
          placeholder={user ? 'Say something to the stadium...' : 'Sign in to join fan chat...'}
          className="flex-1 rounded-xl border border-slate-700/80 bg-slate-900 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-400 focus:border-emerald-500/60 transition"
        />
        <button
          type="submit"
          disabled={sending || (Boolean(user) && !text.trim())}
          aria-label="Send message"
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500 text-slate-950 hover:bg-emerald-400 disabled:opacity-45 transition cursor-pointer"
        >
          <Send className="h-4 w-4" aria-hidden="true" />
        </button>
      </form>
    </section>
  );
}
