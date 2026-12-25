import { useCallback, useState, type FormEvent } from 'react';
import { Mic, MicOff, Send, ShieldCheck, ShieldQuestion, Sparkles, Volume2 } from 'lucide-react';
import { api, ApiError } from '../api';
import { useVoiceAsk } from '../hooks/useVoiceAsk';
import type { AskResponse } from '../types';

interface QAItem {
  id: number;
  question: string;
  response: AskResponse;
}

interface AskMatchPanelProps {
  matchId: string;
  compact?: boolean;
}

const SUGGESTIONS = [
  'Who is the top scorer?',
  'Who has the most wickets?',
  'What is the current score and run rate?',
  'Which over was the biggest?',
  'How many extras so far?',
  'What will the weather be tomorrow?',
];

export function AskMatchPanel({ matchId, compact = false }: AskMatchPanelProps) {
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<QAItem[]>([]);
  const [speakReplies, setSpeakReplies] = useState(false);

  const submitQuestion = useCallback(
    async (rawQ: string) => {
      const q = rawQ.trim();
      if (!q || loading) return;
      setError(null);
      setLoading(true);
      try {
        const response = await api.askMatch(matchId, q);
        setHistory((prev) => [{ id: Date.now(), question: q, response }, ...prev].slice(0, 15));
        setQuestion('');
        if (speakReplies) speak(response.answer);
      } catch (err) {
        setError(err instanceof ApiError ? err.message : 'Unable to ask the match right now.');
      } finally {
        setLoading(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [matchId, loading, speakReplies]
  );

  const { supported: voiceSupported, listening, voiceError, toggleListening, speak } = useVoiceAsk(
    (transcript) => {
      setQuestion(transcript);
      void submitQuestion(transcript);
    }
  );

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void submitQuestion(question);
  };

  return (
    <section
      className={compact ? 'stadium-card rounded-2xl p-4 space-y-3' : 'space-y-4'}
      aria-label="Ask the match AI"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-sky-500/15 text-sky-400 border border-sky-500/25">
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-white">Ask the Match</h2>
            {!compact && (
              <p className="text-[11px] text-slate-400">
                Strictly grounded in stored ball-by-ball stats · Never invents numbers
              </p>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={() => setSpeakReplies((v) => !v)}
          aria-pressed={speakReplies}
          title={speakReplies ? 'Disable read-aloud answers' : 'Read AI answers aloud'}
          className={`rounded-lg border p-1.5 transition cursor-pointer ${
            speakReplies
              ? 'border-sky-400/50 bg-sky-500/15 text-sky-300'
              : 'border-slate-800 bg-slate-900/70 text-slate-500 hover:text-slate-300'
          }`}
        >
          <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>

      {/* Form with Voice Mic */}
      <form onSubmit={handleSubmit} className="flex items-center gap-2">
        <label htmlFor={`ask-input-${compact ? 'side' : 'main'}`} className="sr-only">
          Ask a question about this match
        </label>
        <div className="relative flex-1">
          <input
            id={`ask-input-${compact ? 'side' : 'main'}`}
            type="text"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            maxLength={400}
            placeholder={listening ? 'Listening...' : 'e.g. Who is the top scorer?'}
            className="w-full rounded-xl border border-slate-700/80 bg-slate-900 py-2.5 pl-3 pr-10 text-xs sm:text-sm text-slate-100 placeholder:text-slate-400 focus:border-sky-500/60 transition"
          />
          {voiceSupported && (
            <button
              type="button"
              onClick={toggleListening}
              aria-label={listening ? 'Stop voice input' : 'Ask with voice'}
              title={listening ? 'Stop listening' : 'Voice Ask the Match'}
              className={`absolute right-1.5 top-1/2 -translate-y-1/2 rounded-lg p-1.5 transition cursor-pointer ${
                listening
                  ? 'bg-rose-500 text-white animate-pulse'
                  : 'text-slate-400 hover:text-sky-300 hover:bg-slate-800'
              }`}
            >
              {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            </button>
          )}
        </div>
        <button
          type="submit"
          disabled={loading || !question.trim()}
          className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-sky-500 px-3.5 text-xs font-bold text-slate-950 hover:bg-sky-400 disabled:opacity-45 transition cursor-pointer"
        >
          <Send className="h-3.5 w-3.5" aria-hidden="true" />
          <span className={compact ? 'sr-only' : 'hidden sm:inline'}>{loading ? 'Checking...' : 'Ask'}</span>
        </button>
      </form>

      {/* Suggestion Chips */}
      <div className="flex flex-wrap gap-1.5">
        {(compact ? SUGGESTIONS.slice(0, 3) : SUGGESTIONS).map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => void submitQuestion(s)}
            className="rounded-full border border-slate-700/80 bg-slate-900/70 px-2.5 py-1 text-[11px] text-slate-300 hover:border-sky-500/40 hover:text-sky-200 transition cursor-pointer"
          >
            {s}
          </button>
        ))}
      </div>

      {(error || voiceError) && (
        <p role="alert" className="rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
          {error || voiceError}
        </p>
      )}

      {/* Answers */}
      <div className={`space-y-2.5 ${compact ? 'max-h-56 overflow-y-auto custom-scroll pr-1' : ''}`}>
        {history.length === 0 && !compact && (
          <div className="rounded-xl border border-dashed border-slate-800 bg-slate-950/40 px-4 py-8 text-center">
            <ShieldCheck className="mx-auto h-7 w-7 text-sky-500/50 mb-2" aria-hidden="true" />
            <p className="text-xs sm:text-sm font-semibold text-slate-300">Ask anything about the live match</p>
            <p className="mt-1 text-[11px] text-slate-500">
              Try asking for the top scorer, bowling figures, extras, or even an out-of-scope question to test our guardrail.
            </p>
          </div>
        )}
        {history.map((item) => (
          <article
            key={item.id}
            className={`rounded-xl border p-3 ${
              item.response.refused
                ? 'border-amber-500/30 bg-amber-500/8'
                : 'border-sky-500/25 bg-sky-500/8'
            }`}
          >
            <p className="text-xs font-semibold text-slate-300 mb-1.5">&ldquo;{item.question}&rdquo;</p>
            <p className="text-xs sm:text-sm leading-relaxed text-white">{item.response.answer}</p>
            <div className="mt-2 flex items-center gap-2 text-[10px] font-semibold uppercase tracking-wider">
              {item.response.refused ? (
                <span className="inline-flex items-center gap-1 text-amber-300">
                  <ShieldQuestion className="h-3 w-3" aria-hidden="true" />
                  Refused · Outside match data
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-emerald-300">
                  <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                  Grounded · {item.response.provider}
                </span>
              )}
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
