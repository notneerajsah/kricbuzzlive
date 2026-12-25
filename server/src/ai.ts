import { config } from './config.js';
import type { BallEvent, InningsScorecard, MatchFactSheet, Scorecard } from './cricket.js';

export interface AskResult {
  answer: string;
  grounded: boolean;
  refused: boolean;
  citations: string[];
  provider: string;
}

export interface ModerationResult {
  allowed: boolean;
  reason: string | null;
  category: string | null;
  provider: string;
}

export interface CommentaryResult {
  commentary: string;
  source: 'llm' | 'grounded-fallback';
}

export interface InningsSummaryResult {
  summaryText: string;
  highlights: string[];
  source: 'llm' | 'grounded-fallback';
}

// Fast deterministic moderation patterns (works even with no API key & guarantees low latency)
const ABUSE_PATTERNS: Array<{ pattern: RegExp; category: string; reason: string }> = [
  {
    pattern: /\b(kill\s+(yourself|him|her|them|you)|kys|i\s+will\s+kill|murder\s+you|shoot\s+you|die\s+you|bomb\s+the)\b/i,
    category: 'threat',
    reason: 'Violent threats or self-harm encouragement are not allowed.',
  },
  {
    pattern: /\b(n[i1!]gg[ae3]r|f[a4@]gg[o0]t|ch[i1!]nk|k[i1!]ke|sp[i1!]c|r[e3]t[a4@]rd)\b/i,
    category: 'hate_speech',
    reason: 'Slurs and hate speech are strictly blocked.',
  },
  {
    pattern: /\b(f+u+c+k+\w*|m[o0]th[e3]rf+u+c+k\w*|b[i1!]tch\w*|a+s+s+h+[o0]l[e3]\w*|c+u+n+t+\w*|b[a4@]st[a4@]rd\w*|wh[o0]r[e3]\w*|sl[u0]t\w*|d[i1!]ckh[e3][a4]d\w*|sh[i1!]th[e3][a4]d\w*|p[i1!]ss\s*off)\b/i,
    category: 'profanity_abuse',
    reason: 'Abusive language or profanity is blocked to keep chat friendly.',
  },
  {
    pattern: /\b(bh[e3]nch[o0]d|m[a4@]d[a4@]rch[o0]d|ch[u0]t[i1!]y[a4]|g[a4@]ndu|harami|kutta|kamina|bc\s+mc|mc\s+bc)\b/i,
    category: 'profanity_abuse',
    reason: 'Abusive language is blocked to keep match chat respectful.',
  },
  {
    pattern: /\b(idiot|moron|stupid|loser|pathetic|trash)\s+(player|fan|user|team|umpire|you|he|she)\b/i,
    category: 'harassment',
    reason: 'Personal attacks and abusive insults are not allowed.',
  },
  {
    pattern: /\b(buy\s+crypto|free\s+btc|whatsapp\s*\+?\d{7,}|telegram\s*@\w+|guaranteed\s+fix|match\s+fixing\s+tips)\b/i,
    category: 'spam',
    reason: 'Spam, betting scams, and promotional links are blocked.',
  },
];

// Out-of-scope keywords that cannot be answered from stored ball-by-ball match data
const OUT_OF_SCOPE_PATTERNS: RegExp[] = [
  /\b(weather|rain\s+forecast|temperature|humidity|forecast|wind\s+speed)\b/i,
  /\b(who\s+will\s+win|predict\s+the\s+winner|odds|betting|dream11|fantasy\s+tip)\b/i,
  /\b(world\s+cup\s+19\d\d|world\s+cup\s+20[012]\d|ipl\s+20|career\s+stats|career\s+runs|career\s+average|test\s+career|odi\s+career|all[\s-]time)\b/i,
  /\b(salary|net\s+worth|wife|girlfriend|married|age\s+of|birthday|height|instagram|twitter|coach|umpire\s+name|referee|ticket\s+price|broadcast|channel)\b/i,
  /\b(prime\s+minister|president|capital\s+of|recipe|stock\s+price|bitcoin|python\s+code|write\s+a\s+poem|tell\s+me\s+a\s+joke)\b/i,
  /\b(sachin|dhoni|lara|ponting|warne|kallis|babar|root|williamson|smith)\b/i,
];

const PROVIDER_COOLDOWN_MS = 60_000;
const providerCooldownUntil = new Map<string, number>();

let bgDay = new Date().toISOString().slice(0, 10);
let bgCallsUsedToday = 0;

function resetBgBudgetIfNewDay(): void {
  const today = new Date().toISOString().slice(0, 10);
  if (today !== bgDay) {
    bgDay = today;
    bgCallsUsedToday = 0;
  }
}

export function getBackgroundLLMStats(): { day: string; usedToday: number; dailyLimit: number } {
  resetBgBudgetIfNewDay();
  return {
    day: bgDay,
    usedToday: bgCallsUsedToday,
    dailyLimit: config.llmMaxBackgroundCallsPerDay,
  };
}

function tryConsumeBackgroundBudget(): boolean {
  resetBgBudgetIfNewDay();
  if (config.llmMaxBackgroundCallsPerDay <= 0) return false;
  if (bgCallsUsedToday >= config.llmMaxBackgroundCallsPerDay) return false;
  bgCallsUsedToday += 1;
  return true;
}

async function callSingleProvider(
  llm: typeof config.llm,
  systemPrompt: string,
  userPrompt: string,
  maxTokens: number
): Promise<string | null> {
  if (llm.provider === 'none' || !llm.apiKey) return null;

  const cooldownKey = `${llm.provider}:${llm.model}`;
  const cooldownUntil = providerCooldownUntil.get(cooldownKey) || 0;
  if (Date.now() < cooldownUntil) return null;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 7000);

  try {
    if (llm.provider === 'gemini') {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        llm.model
      )}:generateContent?key=${encodeURIComponent(llm.apiKey)}`;
      const generationConfig: Record<string, unknown> = {
        temperature: 0.2,
        maxOutputTokens: maxTokens,
      };
      // Disable hidden thinking tokens on Gemini 2.5 models so output tokens stay minimal
      if (llm.model.includes('2.5')) {
        generationConfig.thinkingConfig = { thinkingBudget: 0 };
      }
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
          generationConfig,
        }),
      });
      if (!res.ok) {
        if (res.status === 429 || res.status === 404) {
          providerCooldownUntil.set(cooldownKey, Date.now() + PROVIDER_COOLDOWN_MS);
        }
        return null;
      }
      const data = (await res.json()) as {
        candidates?: Array<{
          content?: { parts?: Array<{ text?: string; thought?: boolean }> };
          finishReason?: string;
        }>;
      };
      const parts = data.candidates?.[0]?.content?.parts;
      if (!Array.isArray(parts)) return null;
      const joined = parts
        .filter((p) => !p.thought && typeof p.text === 'string')
        .map((p) => p.text)
        .join('')
        .trim();
      return joined || null;
    }

    if (llm.baseUrl) {
      const res = await fetch(llm.baseUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${llm.apiKey}`,
        },
        signal: controller.signal,
        body: JSON.stringify({
          model: llm.model,
          temperature: 0.2,
          max_tokens: maxTokens,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
        }),
      });
      if (!res.ok) {
        if (res.status === 429 || res.status === 404) {
          providerCooldownUntil.set(cooldownKey, Date.now() + PROVIDER_COOLDOWN_MS);
        }
        return null;
      }
      const data = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      return data.choices?.[0]?.message?.content?.trim() || null;
    }
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

async function callLLM(systemPrompt: string, userPrompt: string, maxTokens = 220): Promise<string | null> {
  for (const llm of config.llmProviders) {
    const out = await callSingleProvider(llm, systemPrompt, userPrompt, maxTokens);
    if (out) return out;
  }
  return null;
}

/**
 * Verifies every numeric literal in an LLM response actually exists in the grounded fact sheet.
 */
export function verifyNumericGrounding(answer: string, allowedNumbers: Set<string>): boolean {
  const tokens = answer.match(/\b\d+(?:\.\d+)?\b/g);
  if (!tokens) return true;
  for (const tok of tokens) {
    if (allowedNumbers.has(tok)) continue;
    const num = Number(tok);
    if (!Number.isFinite(num)) return false;
    if (
      allowedNumbers.has(String(Math.round(num))) ||
      allowedNumbers.has(num.toFixed(1)) ||
      allowedNumbers.has(num.toFixed(2))
    ) {
      continue;
    }
    return false;
  }
  return true;
}

// ---- M6(a): One-line grounded commentary per ball ----
function buildFallbackCommentary(ball: BallEvent, scorecard: Scorecard): string {
  const overLabel = `${ball.over - 1}.${ball.legalBall ? ball.ballInOver : ball.ballInOver}`;
  const score = `${scorecard.battingTeamShort} ${scorecard.runs}/${scorecard.wickets}`;
  const variants = (lines: string[]) => lines[ball.seq % lines.length];

  if (ball.wicket) {
    const out = ball.dismissedBatter || ball.striker;
    if (ball.wicketType === 'bowled') {
      return variants([
        `${overLabel} OUT! ${ball.bowler} shatters the stumps to bowl ${out}. ${score}.`,
        `${overLabel} BOWLED! ${out} beaten through the gate by ${ball.bowler}. ${score}.`,
      ]);
    }
    if (ball.wicketType === 'run out') {
      return `${overLabel} RUN OUT! Brilliant work in the field sends ${out} back. ${score}.`;
    }
    if (ball.wicketType === 'lbw') {
      return `${overLabel} OUT! ${ball.bowler} traps ${out} lbw right in front. ${score}.`;
    }
    if (ball.wicketType === 'stumped') {
      return `${overLabel} STUMPED! ${out} steps out and misses ${ball.bowler}. ${score}.`;
    }
    return variants([
      `${overLabel} WICKET! ${out} caught off ${ball.bowler}! Big breakthrough — ${score}.`,
      `${overLabel} OUT! ${ball.bowler} strikes as ${out} holes out. ${score}.`,
    ]);
  }

  if (ball.extraType === 'wide') {
    return `${overLabel} Wide from ${ball.bowler}, ${ball.runsExtras} extra ${ball.runsExtras === 1 ? 'run' : 'runs'} added. ${score}.`;
  }
  if (ball.extraType === 'noball') {
    return ball.runsBat > 0
      ? `${overLabel} No ball! ${ball.striker} puts it away for ${ball.runsBat} off ${ball.bowler} (${ball.runsTotal} total). ${score}.`
      : `${overLabel} No ball from ${ball.bowler}, free hit coming up! ${score}.`;
  }
  if (ball.extraType === 'bye' || ball.extraType === 'legbye') {
    const label = ball.extraType === 'bye' ? 'bye' : 'leg bye';
    return `${overLabel} ${ball.runsExtras} ${label}${ball.runsExtras === 1 ? '' : 's'} off ${ball.bowler}. ${score}.`;
  }

  if (ball.runsBat === 6) {
    return variants([
      `${overLabel} SIX! ${ball.striker} launches ${ball.bowler} deep into the stands! ${score}.`,
      `${overLabel} MASSIVE! ${ball.striker} sends ${ball.bowler} sailing for 6. ${score}.`,
      `${overLabel} BANG! Clean strike by ${ball.striker} off ${ball.bowler} for six! ${score}.`,
    ]);
  }
  if (ball.runsBat === 4) {
    return variants([
      `${overLabel} FOUR! ${ball.striker} threads the gap off ${ball.bowler} to the rope. ${score}.`,
      `${overLabel} CRACKED! ${ball.striker} puts ${ball.bowler} away for 4. ${score}.`,
      `${overLabel} Lovely timing! ${ball.striker} finds the boundary off ${ball.bowler}. ${score}.`,
    ]);
  }
  if (ball.runsBat === 0) {
    return variants([
      `${overLabel} Dot ball. ${ball.bowler} keeps it tight to ${ball.striker}. ${score}.`,
      `${overLabel} No run — ${ball.striker} defends solidly off ${ball.bowler}. ${score}.`,
      `${overLabel} Good length from ${ball.bowler}, ${ball.striker} plays it straight back. ${score}.`,
    ]);
  }
  return variants([
    `${overLabel} ${ball.runsBat} ${ball.runsBat === 1 ? 'run' : 'runs'}. ${ball.striker} rotates strike off ${ball.bowler}. ${score}.`,
    `${overLabel} Worked away for ${ball.runsBat} by ${ball.striker} against ${ball.bowler}. ${score}.`,
  ]);
}

export async function generateBallCommentary(
  ball: BallEvent,
  scorecard: Scorecard,
  opts: { allowLLM?: boolean } = {}
): Promise<CommentaryResult> {
  const fallback = buildFallbackCommentary(ball, scorecard);
  if (
    opts.allowLLM === false ||
    config.llm.provider === 'none' ||
    !tryConsumeBackgroundBudget()
  ) {
    return { commentary: fallback, source: 'grounded-fallback' };
  }

  const factPayload = {
    overBall: `${ball.over - 1}.${ball.ballInOver}`,
    bowler: ball.bowler,
    striker: ball.striker,
    runsBat: ball.runsBat,
    runsExtras: ball.runsExtras,
    extraType: ball.extraType,
    runsTotal: ball.runsTotal,
    wicket: ball.wicket,
    wicketType: ball.wicketType,
    dismissedBatter: ball.dismissedBatter,
    teamScore: `${scorecard.battingTeamShort} ${scorecard.runs}/${scorecard.wickets}`,
  };

  const text = await callLLM(
    'You are a crisp T20 cricket commentator. Write EXACTLY ONE energetic sentence of commentary strictly from the provided JSON ball data. Do NOT invent field placements, speeds, ball lengths, milestones, or any number not present in the JSON. Max 24 words.',
    JSON.stringify(factPayload),
    70
  );

  if (!text) return { commentary: fallback, source: 'grounded-fallback' };

  const clean = text.replace(/\s+/g, ' ').replace(/^["']|["']$/g, '').trim();
  const allowed = new Set<string>([
    String(ball.over),
    String(ball.over - 1),
    String(ball.ballInOver),
    String(ball.runsBat),
    String(ball.runsExtras),
    String(ball.runsTotal),
    String(scorecard.runs),
    String(scorecard.wickets),
    '0',
    '1',
    '2',
    '3',
    '4',
    '6',
  ]);

  if (clean.length < 10 || clean.length > 220 || !verifyNumericGrounding(clean, allowed)) {
    return { commentary: fallback, source: 'grounded-fallback' };
  }
  return { commentary: clean, source: 'llm' };
}

// ---- M5: AI Chat Moderation ----
export async function moderateChatMessage(text: string): Promise<ModerationResult> {
  const trimmed = text.trim();
  if (!trimmed) {
    return { allowed: false, reason: 'Message cannot be empty.', category: 'empty', provider: 'rules' };
  }
  if (trimmed.length > 300) {
    return {
      allowed: false,
      reason: 'Message exceeds the 300 character limit.',
      category: 'length',
      provider: 'rules',
    };
  }

  for (const rule of ABUSE_PATTERNS) {
    if (rule.pattern.test(trimmed)) {
      return {
        allowed: false,
        reason: rule.reason,
        category: rule.category,
        provider: 'guardrail-rules',
      };
    }
  }

  // Excessive shouting / spam repetition check
  if (/(.)\1{9,}/.test(trimmed)) {
    return {
      allowed: false,
      reason: 'Repeated character spam is not allowed.',
      category: 'spam',
      provider: 'guardrail-rules',
    };
  }

  // Optional LLM moderation pass for subtle harassment/toxicity (user-triggered, never capped by background budget)
  if (config.llm.provider !== 'none') {
    const verdict = await callLLM(
      'You are a live sports chat moderator. Respond with ONLY valid JSON: {"allowed": true/false, "category": "none"|"abuse"|"hate"|"threat"|"spam", "reason": "short reason or empty"}. Allow normal cricket banter, cheering, criticism of bad shots, and excitement. Block harassment, slurs, profanity, threats, and scams.',
      `Message: ${trimmed}`,
      60
    );
    if (verdict) {
      try {
        const jsonMatch = verdict.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
          const parsed = JSON.parse(jsonMatch[0]) as { allowed?: boolean; category?: string; reason?: string };
          if (parsed.allowed === false) {
            return {
              allowed: false,
              reason: parsed.reason || 'Message flagged by AI moderation.',
              category: parsed.category || 'abuse',
              provider: config.llm.provider,
            };
          }
          return { allowed: true, reason: null, category: null, provider: config.llm.provider };
        }
      } catch {
        // Fall through to rules result
      }
    }
  }

  return { allowed: true, reason: null, category: null, provider: 'guardrail-rules' };
}

// ---- M6(b): Grounded "Ask the match" ----
function answerFromFactSheet(question: string, fs: MatchFactSheet): AskResult {
  const q = question.toLowerCase().trim();
  const refusal = (msg: string): AskResult => ({
    answer: msg,
    grounded: true,
    refused: true,
    citations: ['match_data'],
    provider: 'grounded-local',
  });

  if (!q) {
    return refusal('Please ask a question about the current match data, such as the score, top scorer, or best bowler.');
  }

  // Explicit out-of-scope refusal
  if (OUT_OF_SCOPE_PATTERNS.some((re) => re.test(q))) {
    return refusal(
      `I can only answer questions from this match's stored ball-by-ball data (${fs.matchTitle}). I don't have reliable data for that question, so I won't guess.`
    );
  }

  // Empty match before first ball
  if (!fs.lastBall) {
    return refusal(
      `No deliveries have been bowled in ${fs.matchTitle} yet, so there are no stored match statistics to answer that yet.`
    );
  }

  // Specific player lookup (first or last name match against batters & bowlers)
  const mentionedBatter = fs.batters.find((b) => {
    const parts = b.name.toLowerCase().split(/\s+/);
    return q.includes(b.name.toLowerCase()) || parts.some((p) => p.length >= 4 && new RegExp(`\\b${p}\\b`).test(q));
  });
  const mentionedBowler = fs.bowlers.find((bw) => {
    const parts = bw.name.toLowerCase().split(/\s+/);
    return q.includes(bw.name.toLowerCase()) || parts.some((p) => p.length >= 4 && new RegExp(`\\b${p}\\b`).test(q));
  });

  // Top scorer
  if (/\b(top\s*scorer|highest\s*scorer|most\s*runs|leading\s*run|best\s*bat|highest\s*score\s*by|orange\s*cap)\b/.test(q)) {
    if (!fs.topScorer) return refusal('No batting data is recorded yet.');
    const t = fs.topScorer;
    return {
      answer: `${t.name} (${t.team}) is the top scorer with ${t.runs} runs off ${t.balls} balls (${t.fours} fours, ${t.sixes} sixes, SR ${t.strikeRate}).`,
      grounded: true,
      refused: false,
      citations: ['batting_scorecard'],
      provider: 'grounded-local',
    };
  }

  // Best bowler / leading wicket taker
  if (/\b(best\s*bowler|most\s*wickets|leading\s*wicket|top\s*bowler|purple\s*cap|highest\s*wicket)\b/.test(q)) {
    if (!fs.bestBowler) return refusal('No bowling figures are recorded yet.');
    const b = fs.bestBowler;
    return {
      answer: `${b.name} (${b.team}) leads the bowling with ${b.wickets}/${b.runs} in ${b.overs} overs (economy ${b.economy}).`,
      grounded: true,
      refused: false,
      citations: ['bowling_figures'],
      provider: 'grounded-local',
    };
  }

  // Most sixes
  if (/\b(most\s*sixes|maximum\s*sixes|who\s*hit\s*the\s*most\s*six|biggest\s*hitter)\b/.test(q)) {
    if (!fs.mostSixes) return { answer: 'No sixes have been hit in this match yet (0 sixes recorded).', grounded: true, refused: false, citations: ['batting_scorecard'], provider: 'grounded-local' };
    return {
      answer: `${fs.mostSixes.name} (${fs.mostSixes.team}) has hit the most sixes with ${fs.mostSixes.sixes} (${fs.mostSixes.runs} total runs). Out of ${fs.totalSixes} sixes in the match.`,
      grounded: true,
      refused: false,
      citations: ['batting_scorecard'],
      provider: 'grounded-local',
    };
  }

  // Most fours
  if (/\b(most\s*fours|most\s*boundaries)\b/.test(q)) {
    if (!fs.mostFours) return { answer: 'No fours have been hit in this match yet (0 fours recorded).', grounded: true, refused: false, citations: ['batting_scorecard'], provider: 'grounded-local' };
    return {
      answer: `${fs.mostFours.name} (${fs.mostFours.team}) has hit the most fours with ${fs.mostFours.fours}. Match totals: ${fs.totalFours} fours and ${fs.totalSixes} sixes.`,
      grounded: true,
      refused: false,
      citations: ['batting_scorecard'],
      provider: 'grounded-local',
    };
  }

  // Biggest / most expensive over
  if (/\b(biggest\s*over|most\s*expensive\s*over|highest\s*over|best\s*over|runs\s*in\s*an\s*over)\b/.test(q)) {
    if (!fs.biggestOver) return refusal('No overs have been recorded yet.');
    const o = fs.biggestOver;
    return {
      answer: `The biggest over so far is innings ${o.innings}, over ${o.over} bowled by ${o.bowler}, going for ${o.runs} runs (${o.wickets} wicket${o.wickets === 1 ? '' : 's'}).`,
      grounded: true,
      refused: false,
      citations: ['over_summaries'],
      provider: 'grounded-local',
    };
  }

  // Last ball / recent delivery
  if (/\b(last\s*ball|previous\s*ball|latest\s*ball|just\s*happened)\b/.test(q)) {
    const lb = fs.lastBall;
    const outcome = lb.wicket
      ? `a WICKET (${lb.wicketType || 'out'})`
      : lb.extraType
        ? `${lb.runsTotal} runs (${lb.extraType})`
        : `${lb.runsTotal} run${lb.runsTotal === 1 ? '' : 's'}`;
    return {
      answer: `Last ball (innings ${lb.innings}, over ${lb.over}.${lb.ballInOver}): ${lb.bowler} to ${lb.striker} resulted in ${outcome}. Score is ${fs.score} after ${fs.overs} overs.`,
      grounded: true,
      refused: false,
      citations: ['ball_log'],
      provider: 'grounded-local',
    };
  }

  // Last completed over
  if (/\b(last\s*over|previous\s*over)\b/.test(q)) {
    if (!fs.lastCompletedOver) return refusal('No completed over is recorded yet.');
    const o = fs.lastCompletedOver;
    return {
      answer: `Innings ${o.innings}, over ${o.over} by ${o.bowler} yielded ${o.runs} runs and ${o.wickets} wicket${o.wickets === 1 ? '' : 's'} (${o.balls.join(', ')}).`,
      grounded: true,
      refused: false,
      citations: ['over_summaries'],
      provider: 'grounded-local',
    };
  }

  // Specific player stats
  if (mentionedBatter || mentionedBowler) {
    const lines: string[] = [];
    if (mentionedBatter) {
      lines.push(
        `Batting (${mentionedBatter.team}): ${mentionedBatter.runs} runs off ${mentionedBatter.balls} balls (${mentionedBatter.fours}x4, ${mentionedBatter.sixes}x6, SR ${mentionedBatter.strikeRate}), ${mentionedBatter.out ? mentionedBatter.dismissalText : 'not out'}.`
      );
    }
    if (mentionedBowler) {
      lines.push(
        `Bowling (${mentionedBowler.team}): ${mentionedBowler.wickets}/${mentionedBowler.runs} in ${mentionedBowler.overs} overs (econ ${mentionedBowler.economy}, ${mentionedBowler.dots} dots).`
      );
    }
    return {
      answer: lines.join(' '),
      grounded: true,
      refused: false,
      citations: ['batting_scorecard', 'bowling_figures'],
      provider: 'grounded-local',
    };
  }

  // Extras
  if (/\b(extras?|wides?|no[\s-]?balls?|byes?|leg[\s-]?byes?)\b/.test(q)) {
    const e1 = fs.innings1Summary.extras;
    const parts = [
      `Innings 1 (${fs.innings1Summary.team}) extras: ${e1.total} (WD ${e1.wide}, NB ${e1.noball}, B ${e1.bye}, LB ${e1.legbye})`,
    ];
    if (fs.innings2Summary) {
      const e2 = fs.innings2Summary.extras;
      parts.push(
        `Innings 2 (${fs.innings2Summary.team}) extras: ${e2.total} (WD ${e2.wide}, NB ${e2.noball}, B ${e2.bye}, LB ${e2.legbye})`
      );
    }
    return {
      answer: `${parts.join('. ')}. Total match extras: ${fs.totalExtras}.`,
      grounded: true,
      refused: false,
      citations: ['extras'],
      provider: 'grounded-local',
    };
  }

  // Boundaries / sixes / fours / dots totals
  if (/\b(sixes|fours|boundaries|dot\s*balls?|dots)\b/.test(q)) {
    return {
      answer: `Match totals so far: ${fs.totalFours} fours, ${fs.totalSixes} sixes, and ${fs.totalDotBalls} dot balls.`,
      grounded: true,
      refused: false,
      citations: ['ball_log'],
      provider: 'grounded-local',
    };
  }

  // Current batters / crease / partnership
  if (/\b(batting|crease|striker|non[\s-]?striker|partnership|who\s+is\s+playing|at\s+the\s+crease)\b/.test(q)) {
    const s = fs.currentBatters.striker;
    const ns = fs.currentBatters.nonStriker;
    const bw = fs.currentBowler;
    if (!s) {
      return {
        answer: fs.resultText
          ? `The match is completed: ${fs.resultText}.`
          : `Innings ${fs.currentInnings} is currently at ${fs.score} (${fs.overs} ov).`,
        grounded: true,
        refused: false,
        citations: ['scorecard'],
        provider: 'grounded-local',
      };
    }
    return {
      answer: `At the crease: ${s.name}* ${s.runs} (${s.balls}) and ${ns ? `${ns.name} ${ns.runs} (${ns.balls})` : 'none'}. Partnership: ${fs.currentBatters.partnership.runs} runs off ${fs.currentBatters.partnership.balls} balls.${bw ? ` Current bowler: ${bw.name} (${bw.wickets}/${bw.runs} in ${bw.overs}).` : ''}`,
      grounded: true,
      refused: false,
      citations: ['scorecard'],
      provider: 'grounded-local',
    };
  }

  // Target / required rate / chase / win equation
  if (/\b(target|need|required|chase|rrr|how\s+many\s+runs\s+to\s+win|equation)\b/.test(q)) {
    if (fs.target === null) {
      return {
        answer: `We are still in innings 1 (${fs.innings1Summary.team} ${fs.innings1Summary.score} in ${fs.innings1Summary.overs} ov, RR ${fs.innings1Summary.runRate}), so no target has been set yet.`,
        grounded: true,
        refused: false,
        citations: ['scorecard'],
        provider: 'grounded-local',
      };
    }
    if (fs.status === 'completed' && fs.resultText) {
      return {
        answer: `Match completed! ${fs.resultText}. Target was ${fs.target}.`,
        grounded: true,
        refused: false,
        citations: ['scorecard'],
        provider: 'grounded-local',
      };
    }
    return {
      answer: `Target is ${fs.target}. ${fs.innings2Summary?.team || 'Chasing side'} need ${fs.requiredRuns} runs from ${fs.ballsRemaining} balls (RRR ${fs.requiredRunRate}).`,
      grounded: true,
      refused: false,
      citations: ['scorecard'],
      provider: 'grounded-local',
    };
  }

  // Fall of wickets
  if (/\b(fall\s+of\s+wickets|wickets?\s+fell|who\s+got\s+out|dismissed)\b/.test(q)) {
    if (fs.fallOfWickets.length === 0) {
      return { answer: 'No wickets have fallen in this match yet.', grounded: true, refused: false, citations: ['fall_of_wickets'], provider: 'grounded-local' };
    }
    const list = fs.fallOfWickets
      .slice(-5)
      .map((f) => `${f.wicketNumber}-${f.runs} (${f.batter}, ${f.overs} ov)`)
      .join(', ');
    return {
      answer: `Recent fall of wickets (${fs.fallOfWickets.length} total): ${list}.`,
      grounded: true,
      refused: false,
      citations: ['fall_of_wickets'],
      provider: 'grounded-local',
    };
  }

  // Score / run rate / overs / match summary / result
  if (/\b(score|run\s*rate|crr|overs?|status|summary|who\s+won|result|match)\b/.test(q)) {
    const inn1 = `Innings 1: ${fs.innings1Summary.team} ${fs.innings1Summary.score} (${fs.innings1Summary.overs} ov, RR ${fs.innings1Summary.runRate})`;
    const inn2 = fs.innings2Summary
      ? ` | Innings 2: ${fs.innings2Summary.team} ${fs.innings2Summary.score} (${fs.innings2Summary.overs} ov, RR ${fs.innings2Summary.runRate})`
      : '';
    const res = fs.resultText ? ` — ${fs.resultText}` : '';
    return {
      answer: `${fs.matchTitle} at ${fs.venue}: ${inn1}${inn2}${res}.`,
      grounded: true,
      refused: false,
      citations: ['scorecard'],
      provider: 'grounded-local',
    };
  }

  // Default: refuse honestly rather than guessing!
  return refusal(
    `I can only answer questions supported by ${fs.matchTitle}'s stored ball-by-ball data (score, batters, bowlers, run rate, overs, extras, boundaries, wickets, target). I couldn't find an answer to that in the match data.`
  );
}

export async function askTheMatch(question: string, factSheet: MatchFactSheet): Promise<AskResult> {
  const q = question.trim();
  if (!q) {
    return answerFromFactSheet(q, factSheet);
  }
  if (OUT_OF_SCOPE_PATTERNS.some((re) => re.test(q))) {
    return answerFromFactSheet(q, factSheet);
  }

  // Always compute deterministic fallback ready as safety net & grounding verifier
  const local = answerFromFactSheet(q, factSheet);

  if (config.llm.provider === 'none') {
    return local;
  }

  // Strip the Set before serializing to JSON
  const { allowedNumbers, ...serializableFacts } = factSheet;
  const systemPrompt = [
    'You are Krikbuzz AI, a strictly grounded live cricket analyst.',
    'Answer the user question ONLY using the provided MATCH_DATA JSON.',
    'RULES:',
    '1. NEVER invent, estimate, or calculate numbers not directly supported by MATCH_DATA.',
    '2. Keep answers concise (1-3 sentences) and cite exact figures from MATCH_DATA.',
    '3. If the question cannot be answered from MATCH_DATA (e.g., weather, career stats, future predictions, missing players, trivia), reply starting with "REFUSED:" explaining that the stored match data does not contain that information.',
  ].join('\n');

  const raw = await callLLM(
    systemPrompt,
    `MATCH_DATA:\n${JSON.stringify(serializableFacts)}\n\nQUESTION: ${q}`,
    260
  );

  if (!raw) return local;

  const isRefusal = /^REFUSED:/i.test(raw);
  const cleaned = raw.replace(/^REFUSED:\s*/i, '').trim();

  if (!isRefusal && !verifyNumericGrounding(cleaned, allowedNumbers)) {
    // Safety net: LLM introduced an ungrounded number -> return verified deterministic answer!
    return local;
  }

  return {
    answer: cleaned,
    grounded: true,
    refused: isRefusal,
    citations: ['match_data'],
    provider: config.llm.provider,
  };
}

// ---- G2: Innings summary with 3 grounded highlights ----
export async function generateInningsSummary(
  inn: InningsScorecard,
  matchTitle: string,
  opts: { allowLLM?: boolean } = {}
): Promise<InningsSummaryResult> {
  const topBatter = [...inn.batters].sort((a, b) => b.runs - a.runs || a.balls - b.balls)[0];
  const bestBowler = [...inn.bowlers].sort((a, b) => b.wickets - a.wickets || a.runs - b.runs)[0];
  const bigOver = [...inn.oversList].sort((a, b) => b.runs - a.runs)[0];

  const highlights: string[] = [];
  if (topBatter) {
    highlights.push(
      `Top knock: ${topBatter.name} smashed ${topBatter.runs} (${topBatter.balls}b, ${topBatter.fours}x4, ${topBatter.sixes}x6, SR ${topBatter.strikeRate}).`
    );
  }
  if (bestBowler) {
    highlights.push(
      `Pick of bowlers: ${bestBowler.name} returned ${bestBowler.wickets}/${bestBowler.runs} in ${bestBowler.overs} overs (econ ${bestBowler.economy}).`
    );
  }
  if (bigOver) {
    highlights.push(
      `Momentum swing: Over ${bigOver.over} by ${bigOver.bowler} went for ${bigOver.runs} runs (${bigOver.wickets} wkt).`
    );
  }
  while (highlights.length < 3) {
    highlights.push(`Extras conceded: ${inn.extras.total} (WD ${inn.extras.wide}, NB ${inn.extras.noball}, B ${inn.extras.bye}, LB ${inn.extras.legbye}).`);
  }

  const targetNote = inn.innings === 1 ? ` ${inn.bowlingTeam} need ${inn.runs + 1} to win.` : '';
  const fallbackSummary = `${inn.battingTeam} posted ${inn.runs}/${inn.wickets} in ${inn.overs} overs (RR ${inn.runRate}).${targetNote}`;

  if (
    opts.allowLLM !== false &&
    config.llm.provider !== 'none' &&
    tryConsumeBackgroundBudget()
  ) {
    const payload = {
      matchTitle,
      innings: inn.innings,
      battingTeam: inn.battingTeam,
      score: `${inn.runs}/${inn.wickets}`,
      overs: inn.overs,
      runRate: inn.runRate,
      topBatter,
      bestBowler,
      biggestOver: bigOver ? { over: bigOver.over, bowler: bigOver.bowler, runs: bigOver.runs, wickets: bigOver.wickets } : null,
      extras: inn.extras.total,
    };
    const text = await callLLM(
      'Summarize the completed cricket innings strictly from the JSON in JSON format: {"summary": "1 sentence", "highlights": ["h1", "h2", "h3"]}. Do not invent any numbers.',
      JSON.stringify(payload),
      180
    );
    if (text) {
      try {
        const match = text.match(/\{[\s\S]*\}/);
        if (match) {
          const parsed = JSON.parse(match[0]) as { summary?: string; highlights?: string[] };
          if (parsed.summary && Array.isArray(parsed.highlights) && parsed.highlights.length === 3) {
            return {
              summaryText: parsed.summary,
              highlights: parsed.highlights.slice(0, 3),
              source: 'llm',
            };
          }
        }
      } catch {
        // Use fallback
      }
    }
  }

  return {
    summaryText: fallbackSummary,
    highlights: highlights.slice(0, 3),
    source: 'grounded-fallback',
  };
}
