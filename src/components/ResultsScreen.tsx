import { useMemo, useRef, useState, type CSSProperties } from 'react';
import type { DailyResult } from '../game/persistence';
import type { ScoreBreakdown } from '../game/scoring';
import { formatTime } from '../game/scoring';
import { formatShortDate, msUntilNextPuzzle, formatCountdown } from '../game/seed';
import {
  buildResultGrid,
  buildSharePayload,
  copyText,
  getGameUrl,
  shareResult,
  type ShareEnvironment,
  type ShareOutcome,
} from '../game/share';
import type { Puzzle } from '../game/types';
import { ArrowRightIcon, CheckIcon, CopyIcon, ShareIcon, StatsIcon } from './Icons';

export interface LastRun {
  dateKey: string;
  score: ScoreBreakdown;
  accepted: boolean;
}

interface ResultsScreenProps {
  puzzle: Puzzle;
  official: DailyResult | null;
  lastRun: LastRun | null;
  now: number;
  onPlay: () => void;
  onHome: () => void;
  onStats: () => void;
}

type Note =
  | { kind: 'idle' }
  | { kind: 'shared' }
  | { kind: 'copied'; via: 'share-fallback' | 'copy-button' }
  | { kind: 'cancelled' }
  | { kind: 'failed' };

function resolveShareEnvironment(): ShareEnvironment {
  if (typeof navigator === 'undefined') return {};
  const nav = navigator as Navigator & {
    share?: (data: { title?: string; text: string }) => Promise<void>;
  };
  const env: ShareEnvironment = {};
  if (typeof nav.share === 'function') {
    env.share = (data) => nav.share!(data);
  }
  if (nav.clipboard && typeof nav.clipboard.writeText === 'function') {
    env.clipboard = {
      writeText: (text) => nav.clipboard.writeText(text),
    };
  }
  return env;
}

export function ResultsScreen({ puzzle, official, lastRun, now, onPlay, onHome, onStats }: ResultsScreenProps) {
  const [note, setNote] = useState<Note>({ kind: 'idle' });
  const manualRef = useRef<HTMLTextAreaElement>(null);

  const gameUrl = useMemo(
    () => getGameUrl(typeof window === 'undefined' ? { origin: '', pathname: '/' } : window.location),
    [],
  );

  const payload = useMemo(() => {
    if (!official) return null;
    return buildSharePayload(
      {
        challengeNumber: official.challengeNumber,
        moves: official.moves,
        efficiency: official.efficiency,
      },
      gameUrl,
    );
  }, [official, gameUrl]);

  const grid = useMemo(() => (official ? buildResultGrid(official.efficiency) : []), [official]);

  /* ---------------- not solved yet ---------------- */
  if (!official || !payload) {
    return (
      <div className="screen mx-auto flex w-full max-w-6xl flex-1 flex-col px-5 pb-10 pt-7 sm:px-8 sm:pt-10">
        <p className="eyebrow">Daily result</p>
        <h1 className="display-title mt-5 max-w-[18ch]">
          Today&rsquo;s maze is
          <br />
          still open.
        </h1>
        <p className="mt-5 max-w-[34rem] text-[1.05rem] leading-relaxed text-ash">
          No official score yet for No. {puzzle.challengeNumber}. Finish today&rsquo;s maze to lock in
          your moves, efficiency and rating.
        </p>
        <div className="mt-8 flex flex-wrap gap-3">
          <button type="button" className="btn btn-primary btn-lg" onClick={onPlay}>
            <span className="btn-label">Play today&rsquo;s maze</span>
            <ArrowRightIcon size={19} />
          </button>
          <button type="button" className="btn btn-secondary btn-lg" onClick={onHome}>
            Home
          </button>
        </div>
      </div>
    );
  }

  const countdown = formatCountdown(msUntilNextPuzzle(new Date(now)));
  const practiceNote =
    lastRun && lastRun.dateKey === puzzle.dateKey && !lastRun.accepted ? lastRun : null;
  const ratingLabel = official.rating.charAt(0).toUpperCase() + official.rating.slice(1);

  const handleShare = async () => {
    const outcome: ShareOutcome = await shareResult(payload, resolveShareEnvironment());
    if (outcome === 'shared') setNote({ kind: 'shared' });
    else if (outcome === 'copied') setNote({ kind: 'copied', via: 'share-fallback' });
    else if (outcome === 'cancelled') setNote({ kind: 'cancelled' });
    else {
      setNote({ kind: 'failed' });
      // Let the user copy manually: select the fallback text after it renders.
      window.setTimeout(() => manualRef.current?.select(), 60);
    }
  };

  const handleCopy = async () => {
    const nav = typeof navigator === 'undefined' ? undefined : navigator.clipboard;
    const ok = await copyText(payload.text, nav);
    setNote(ok ? { kind: 'copied', via: 'copy-button' } : { kind: 'failed' });
    if (!ok) window.setTimeout(() => manualRef.current?.select(), 60);
  };

  const statCells: Array<{ id: string; label: string; value: string; hint: string }> = [
    { id: 'stat-par', label: 'PAR', value: String(official.par), hint: 'optimal route' },
    {
      id: 'stat-extra',
      label: 'Extra moves',
      value: official.extraMoves === 0 ? '0' : `+${official.extraMoves}`,
      hint: 'over PAR',
    },
    { id: 'stat-efficiency', label: 'Efficiency', value: `${official.efficiency}%`, hint: 'PAR ÷ your moves' },
    { id: 'stat-time', label: 'Time', value: formatTime(official.timeMs), hint: 'start to finish' },
  ];

  return (
    <div className="screen mx-auto flex w-full max-w-6xl flex-1 flex-col px-5 pb-10 pt-6 sm:px-8 sm:pt-9">
      {/* Meta line ------------------------------------------------------- */}
      <div className="rise flex flex-wrap items-center justify-between gap-x-4 gap-y-2" style={{ '--d': 0 } as CSSProperties}>
        <p className="eyebrow whitespace-nowrap">
          Daily result <span className="text-dim">/</span> No. {official.challengeNumber}
          <span className="hidden sm:inline">
            <span className="mx-2 text-dim">/</span>
            {formatShortDate(official.dateKey)}
          </span>
        </p>
        <p className="font-mono text-[10.5px] uppercase tracking-[0.14em] text-ash">
          Next maze in <span className="num text-[12px] tracking-[0.04em] text-bone">{countdown}</span>
        </p>
      </div>

      <div className="results-grid mt-6 flex-1 sm:mt-8">
        {/* Left: score -------------------------------------------------- */}
        <section aria-labelledby="rating-title" className="min-w-0">
          <p className="mono-label rise" style={{ '--d': 1 } as CSSProperties}>
            Rating
          </p>
          <h1 id="rating-title" data-testid="rating" className="display-xl rise mt-2" style={{ '--d': 1 } as CSSProperties}>
            {ratingLabel}
          </h1>
          <p className="rise mt-3 max-w-[30rem] text-[1.02rem] leading-relaxed text-ash" style={{ '--d': 2 } as CSSProperties}>
            {ratingDescription(official)}
          </p>

          <div className="rise mt-7 flex items-end gap-3" style={{ '--d': 2 } as CSSProperties}>
            <span
              data-testid="moves-final"
              className="num text-[clamp(4rem,13vw,6.5rem)] leading-[0.8] tracking-[-0.045em] text-bone"
            >
              {official.moves}
            </span>
            <div className="pb-1">
              <div className="text-[1.05rem] font-semibold leading-tight text-bone">
                {official.moves === 1 ? 'move' : 'moves'}
              </div>
              <div className="mt-0.5 font-mono text-[10.5px] uppercase tracking-[0.14em] text-ash">
                {official.extraMoves === 0 ? 'exactly on PAR' : `${official.extraMoves} over PAR ${official.par}`}
              </div>
            </div>
          </div>

          {practiceNote && (
            <div
              data-testid="practice-note"
              className="rise mt-5 max-w-[32rem] rounded-2xl border border-line bg-ink-2 px-4 py-3 text-[0.85rem] leading-relaxed text-ash"
              style={{ '--d': 3 } as CSSProperties}
            >
              <span className="font-semibold text-bone">Practice run:</span>{' '}
              <span className="num text-bone">{practiceNote.score.moves}</span> moves in{' '}
              <span className="num text-bone">{formatTime(practiceNote.score.timeMs)}</span> (
              {practiceNote.score.rating.label}). Your official score is unchanged &mdash; only your
              first completion counts.
            </div>
          )}

          <dl className="mt-7 grid grid-cols-2 gap-x-6 sm:grid-cols-4">
            {statCells.map((cell, index) => (
              <div
                key={cell.label}
                className="stat-cell rise"
                style={{ '--d': 3 + index * 0.5 } as CSSProperties}
              >
                <dt className="metric-label">{cell.label}</dt>
                <dd data-testid={cell.id} className="num mt-2.5 text-[1.65rem] leading-none text-bone">
                  {cell.value}
                </dd>
                {cell.hint && (
                  <dd className="mt-1.5 font-mono text-[10px] uppercase tracking-[0.12em] text-dim">
                    {cell.hint}
                  </dd>
                )}
              </div>
            ))}
          </dl>

          {/* Actions ---------------------------------------------------- */}
          <div className="rise mt-8 flex flex-col gap-2.5" style={{ '--d': 6 } as CSSProperties}>
            <button
              type="button"
              data-testid="challenge-button"
              className="btn btn-primary btn-lg w-full sm:w-auto sm:self-start sm:px-9"
              onClick={handleShare}
            >
              <ShareIcon size={19} />
              <span className="btn-label">Challenge a friend</span>
            </button>
            <div className="flex flex-col gap-2.5 sm:flex-row">
              <button type="button" data-testid="copy-button" className="btn btn-secondary w-full sm:w-auto" onClick={handleCopy}>
                {note.kind === 'copied' ? <CheckIcon size={17} /> : <CopyIcon size={17} />}
                Copy message
              </button>
              <button type="button" data-testid="stats-button" className="btn btn-secondary w-full sm:w-auto" onClick={onStats}>
                <StatsIcon size={17} />
                View statistics
              </button>
              <button type="button" className="btn btn-quiet w-full sm:w-auto" onClick={onPlay}>
                Replay
              </button>
            </div>

            <div aria-live="polite" className="min-h-[1.25rem]">
              {note.kind === 'shared' && (
                <p className="flex items-center gap-2 text-[0.85rem] text-lime">
                  <CheckIcon size={15} /> Share sheet opened.
                </p>
              )}
              {note.kind === 'copied' && (
                <p className="flex items-center gap-2 text-[0.85rem] text-lime">
                  <CheckIcon size={15} />
                  {note.via === 'share-fallback'
                    ? 'Copied to your clipboard — paste it into any chat.'
                    : 'Message copied to your clipboard.'}
                </p>
              )}
              {note.kind === 'cancelled' && (
                <p className="text-[0.85rem] text-ash">Share cancelled. Nothing was posted.</p>
              )}
              {note.kind === 'failed' && (
                <p className="text-[0.85rem] text-ash">
                  Sharing isn&rsquo;t available here. Select and copy the message below.
                </p>
              )}
            </div>

            {note.kind === 'failed' && (
              <textarea
                ref={manualRef}
                className="manual-copy"
                readOnly
                aria-label="Share message"
                value={payload.text}
                onFocus={(event) => event.currentTarget.select()}
              />
            )}
          </div>
        </section>

        {/* Right: share card -------------------------------------------- */}
        <aside className="results-card min-w-0" aria-label="Share card preview">
          <div className="results-card-inner rise" style={{ '--d': 3 } as CSSProperties}>
            <div className="flex items-center justify-between gap-3">
              <span className="metric-label">Spoiler-free share card</span>
              <span className="font-mono text-[10.5px] uppercase tracking-[0.14em] text-dim">3 &times; 3</span>
            </div>

            <div className="mt-5 flex flex-wrap items-center gap-x-6 gap-y-5">
              <div className="share-grid" data-testid="share-grid" aria-hidden="true">
                {grid.flat().map((tile, index) => (
                  <span
                    key={index}
                    className={`share-tile${tile === 'empty' ? ' share-tile--empty' : ''}`}
                    style={{ '--i': index } as CSSProperties}
                  />
                ))}
              </div>
              <div className="min-w-0">
                <div className="text-[2rem] font-black uppercase leading-none tracking-[-0.02em] text-bone">
                  {ratingLabel}
                </div>
                <div className="mt-2 font-mono text-[11px] uppercase tracking-[0.13em] text-ash">
                  {official.moves} moves &middot; {official.efficiency}% eff.
                </div>
                <p className="mt-3 max-w-[15rem] text-[0.8125rem] leading-relaxed text-dim">
                  One tile per ninth of efficiency. No walls, route, checkpoints or PAR.
                </p>
              </div>
            </div>

            <div className="mt-5 border-t border-line pt-4">
              <div className="metric-label">Message preview</div>
              <pre
                data-testid="share-preview"
                className="share-preview mt-2.5 whitespace-pre-wrap font-mono text-[11.5px] leading-[1.65] text-ash"
              >
                {payload.text}
              </pre>
            </div>

            <p className="mt-4 text-[0.78rem] leading-relaxed text-dim">
              Locks in as your official run. Replays are practice and never change it.
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}

function ratingDescription(result: DailyResult): string {
  switch (result.rating) {
    case 'perfect':
      return 'The optimal route. Not a single move wasted.';
    case 'excellent':
      return 'Within a few moves of the perfect route.';
    case 'good':
      return 'Maze solved. A tighter route is waiting tomorrow.';
    default:
      return 'Three checkpoints collected and out the exit. Come back tomorrow for a cleaner run.';
  }
}
