import type { CSSProperties } from 'react';
import type { PlayerStats } from '../game/stats';
import { formatCompactDate } from '../game/seed';
import { formatTime } from '../game/scoring';
import { ArrowRightIcon } from './Icons';

interface StatsScreenProps {
  stats: PlayerStats;
  onPlay: () => void;
  onHome: () => void;
}

function ratingLabel(rating: string): string {
  return rating.charAt(0).toUpperCase() + rating.slice(1);
}

function dash(value: string | number | null | undefined, suffix = ''): string {
  if (value === null || value === undefined) return '—';
  return `${value}${suffix}`;
}

export function StatsScreen({ stats, onPlay, onHome }: StatsScreenProps) {
  const pb = stats.personalBest;

  const cells: Array<{ label: string; value: string; hint: string }> = [
    {
      label: 'Current streak',
      value: String(stats.currentStreak),
      hint: stats.currentStreak === 1 ? 'day in a row' : 'days in a row',
    },
    {
      label: 'Longest streak',
      value: String(stats.longestStreak),
      hint: 'best run of days',
    },
    {
      label: 'Total solved',
      value: String(stats.totalSolved),
      hint: stats.totalSolved === 1 ? 'maze completed' : 'mazes completed',
    },
    {
      label: 'Personal best',
      value: pb ? String(pb.moves) : '—',
      hint: pb ? `moves · ${formatCompactDate(pb.dateKey)}` : 'finish a maze to set one',
    },
    {
      label: 'Average efficiency',
      value: dash(stats.averageEfficiency, '%'),
      hint: 'PAR ÷ actual moves',
    },
    {
      label: 'Best efficiency',
      value: dash(stats.bestEfficiency, '%'),
      hint: 'highest single run',
    },
    {
      label: 'Avg over PAR',
      value:
        stats.averageExtraMoves === null
          ? '—'
          : stats.averageExtraMoves > 0
            ? `+${stats.averageExtraMoves}`
            : '0',
      hint: 'extra moves per maze',
    },
    {
      label: 'Today',
      value: stats.solvedToday ? 'Solved' : 'Open',
      hint: stats.solvedToday ? 'score locked in' : 'no official score yet',
    },
  ];

  return (
    <div className="screen mx-auto flex w-full max-w-6xl flex-1 flex-col px-5 pb-12 pt-7 sm:px-8 sm:pt-10">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div>
          <p className="eyebrow">Your record</p>
          <h1 className="display-title mt-4">Statistics</h1>
        </div>
        <p className="max-w-[22rem] pb-1 text-sm leading-relaxed text-ash">
          Every daily maze counts once — your first finish is your official score. Saved on this
          device only.
        </p>
      </div>

      {/* Metric grid ---------------------------------------------------- */}
      <dl className="mt-8 grid grid-cols-2 gap-x-6 sm:grid-cols-4 sm:gap-x-8">
        {cells.map((cell, index) => (
          <div
            key={cell.label}
            className="stat-cell rise"
            style={{ '--d': index * 0.6 } as CSSProperties}
          >
            <dt className="metric-label">{cell.label}</dt>
            <dd
              className={`num mt-3 leading-none text-bone ${
                cell.value.length > 5 ? 'text-[1.55rem]' : 'text-[2rem]'
              }`}
            >
              {cell.value}
            </dd>
            <dd className="mt-2 font-mono text-[10px] uppercase tracking-[0.12em] text-dim">
              {cell.hint}
            </dd>
          </div>
        ))}
      </dl>

      {/* History -------------------------------------------------------- */}
      <section className="mt-10" aria-labelledby="history-title">
        <div className="flex items-baseline justify-between gap-4">
          <h2 id="history-title" className="text-[1.35rem] font-extrabold uppercase leading-none tracking-[-0.01em]">
            History
          </h2>
          <span className="font-mono text-[10.5px] uppercase tracking-[0.14em] text-ash">
            {stats.history.length} {stats.history.length === 1 ? 'entry' : 'entries'}
          </span>
        </div>

        {stats.history.length === 0 ? (
          <div className="mt-4 border-t border-line py-10">
            <p className="text-[1.05rem] font-semibold text-bone">No solved mazes yet.</p>
            <p className="mt-1.5 max-w-[28rem] text-sm leading-relaxed text-ash">
              Finish today&rsquo;s maze to start your streak and log your first official result.
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <button type="button" className="btn btn-primary" onClick={onPlay}>
                <span className="btn-label">Play today&rsquo;s maze</span>
                <ArrowRightIcon size={18} />
              </button>
              <button type="button" className="btn btn-secondary" onClick={onHome}>
                Back home
              </button>
            </div>
          </div>
        ) : (
          <ul className="mt-4 border-b border-line">
            {stats.history.map((result) => (
              <li
                key={result.dateKey}
                className="history-row flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-t border-line py-4"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                    <span className="text-[0.95rem] font-semibold text-bone">
                      {formatCompactDate(result.dateKey)}
                    </span>
                    <span className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-dim">
                      No. {result.challengeNumber}
                    </span>
                  </div>
                  <div className="mt-1.5 flex items-center gap-2 font-mono text-[10.5px] uppercase tracking-[0.12em]">
                    <span className={result.rating === 'perfect' ? 'text-lime' : 'text-ash'}>
                      {ratingLabel(result.rating)}
                    </span>
                    <span className="text-dim">&middot;</span>
                    <span className="text-ash">
                      {result.extraMoves === 0 ? 'on PAR' : `+${result.extraMoves} over PAR`}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-5 sm:gap-8">
                  <div className="text-right">
                    <div className="metric-label">Moves</div>
                    <div className="num mt-1 text-[1.05rem] text-bone">{result.moves}</div>
                  </div>
                  <div className="hidden text-right sm:block">
                    <div className="metric-label">PAR</div>
                    <div className="num mt-1 text-[1.05rem] text-ash">{result.par}</div>
                  </div>
                  <div className="text-right">
                    <div className="metric-label">Efficiency</div>
                    <div className="num mt-1 text-[1.05rem] text-bone">{result.efficiency}%</div>
                  </div>
                  <div className="text-right">
                    <div className="metric-label">Time</div>
                    <div className="num mt-1 text-[1.05rem] text-bone">{formatTime(result.timeMs)}</div>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <p className="mt-8 font-mono text-[10.5px] uppercase tracking-[0.14em] text-dim">
        New maze every day at 00:00 UTC &middot; same maze for everyone
      </p>
    </div>
  );
}
