import type { CSSProperties } from 'react';
import type { ActiveGameSnapshot } from '../game/persistence';
import { formatCountdown, formatShortDate, msUntilNextPuzzle } from '../game/seed';
import { formatTime } from '../game/scoring';
import type { PlayerStats } from '../game/stats';
import type { Puzzle } from '../game/types';
import { Blueprint } from './Blueprint';
import { ArrowRightIcon } from './Icons';

interface HomeScreenProps {
  puzzle: Puzzle;
  stats: PlayerStats;
  activeGame: ActiveGameSnapshot | null;
  now: number;
  onPlay: () => void;
  onViewResult: () => void;
}

export function HomeScreen({ puzzle, stats, activeGame, now, onPlay, onViewResult }: HomeScreenProps) {
  const solvedToday = stats.solvedToday;
  const countdown = formatCountdown(msUntilNextPuzzle(new Date(now)));
  const pb = stats.personalBest;
  const inProgress = !solvedToday && activeGame !== null && activeGame.moves > 0;

  return (
    <div className="screen mx-auto flex w-full max-w-6xl flex-1 flex-col px-5 pb-8 pt-7 sm:px-8 sm:pt-10 lg:pb-14">
      <div className="home-grid flex-1">
        {/* Copy ---------------------------------------------------------- */}
        <section className="home-copy" aria-labelledby="home-title">
          <p className="eyebrow rise" style={{ '--d': 0 } as CSSProperties}>
            The daily maze challenge
          </p>
          <h1 id="home-title" className="wordmark rise mt-5" style={{ '--d': 1 } as CSSProperties}>
            Gridlock
          </h1>
          <p
            className="rise mt-6 max-w-[27rem] text-[clamp(1.15rem,2.3vw,1.5rem)] font-medium leading-[1.3] tracking-[-0.015em] text-bone"
            style={{ '--d': 2 } as CSSProperties}
          >
            Three checkpoints. One exit.
            <br />
            <span className="text-ash">How few moves can you make?</span>
          </p>

          <div
            className="rise mt-8 flex flex-wrap items-center gap-3"
            style={{ '--d': 3 } as CSSProperties}
          >
            {solvedToday ? (
              <>
                <button type="button" data-testid="view-result-button" className="btn btn-primary btn-lg" onClick={onViewResult}>
                  <span className="btn-label">View today&rsquo;s result</span>
                  <ArrowRightIcon size={19} />
                </button>
                <button type="button" data-testid="play-button" className="btn btn-secondary btn-lg" onClick={onPlay}>
                  Replay
                </button>
              </>
            ) : (
              <button type="button" data-testid="play-button" className="btn btn-primary btn-lg" onClick={onPlay}>
                <span className="btn-label">Play today</span>
                <ArrowRightIcon size={19} />
              </button>
            )}
          </div>

          {inProgress && activeGame && (
            <p className="rise mt-4 font-mono text-[11px] uppercase tracking-[0.14em] text-ash" style={{ '--d': 4 } as CSSProperties}>
              Run in progress &middot; {activeGame.moves} {activeGame.moves === 1 ? 'move' : 'moves'}
              {' · '}
              {formatTime(activeGame.elapsedMs)}
            </p>
          )}

          <div
            className="rise mt-6 flex flex-col gap-1 font-mono text-[11px] uppercase tracking-[0.14em] text-ash sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-2 sm:gap-y-1"
            style={{ '--d': 5 } as CSSProperties}
          >
            <span>
              No. {puzzle.challengeNumber}
              <span className="mx-2 text-dim">/</span>
              {formatShortDate(puzzle.dateKey)}
            </span>
            <span className="whitespace-nowrap">
              <span aria-hidden="true" className="mr-2 hidden text-dim sm:inline">
                /
              </span>
              <span className="text-dim">Next maze in</span>{' '}
              <span data-testid="countdown" className="num text-[12px] tracking-[0.04em] text-bone">
                {countdown}
              </span>
            </span>
          </div>
        </section>

        {/* Today's maze blueprint ---------------------------------------- */}
        <div className="home-visual">
          <Blueprint puzzle={puzzle} delay={3} />
        </div>

        {/* Stats strip ---------------------------------------------------- */}
        <section className="home-stats rise" aria-label="Your record" style={{ '--d': 4 } as CSSProperties}>
          <div className="grid grid-cols-3 border-y border-line">
            <div className="py-4 pr-3">
              <div className="metric-label">Streak</div>
              <div className="mt-2 flex items-baseline gap-1.5">
                <span className="num text-[1.7rem] leading-none">{stats.currentStreak}</span>
                <span className="text-xs text-ash">{stats.currentStreak === 1 ? 'day' : 'days'}</span>
              </div>
            </div>
            <div className="border-l border-line px-4 py-4 sm:px-6">
              <div className="metric-label">Best</div>
              <div className="mt-2 flex items-baseline gap-1.5">
                {pb ? (
                  <>
                    <span className="num text-[1.7rem] leading-none">{pb.moves}</span>
                    <span className="text-xs text-ash">moves</span>
                  </>
                ) : (
                  <>
                    <span className="num text-[1.7rem] leading-none text-dim">&mdash;</span>
                    <span className="text-xs text-ash">no runs yet</span>
                  </>
                )}
              </div>
            </div>
            <div className="border-l border-line py-4 pl-4 sm:pl-6">
              <div className="metric-label">Solved</div>
              <div className="mt-2 flex items-baseline gap-1.5">
                <span className="num text-[1.7rem] leading-none">{stats.totalSolved}</span>
                <span className="text-xs text-ash">{stats.totalSolved === 1 ? 'maze' : 'mazes'}</span>
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
