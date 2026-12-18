import type { CSSProperties } from 'react';
import { formatCompactDate } from '../game/seed';
import type { Puzzle } from '../game/types';

/**
 * Home-screen hero visual: today's actual maze rendered as walls only, with
 * START and EXIT marked. It doubles as an honest preview of the day's puzzle
 * and never reveals checkpoints or the route.
 */
export function Blueprint({ puzzle, delay = 3 }: { puzzle: Puzzle; delay?: number }) {
  return (
    <figure
      className="blueprint rise m-0"
      style={{ '--d': delay } as CSSProperties}
      aria-label={`Preview of today's maze, number ${puzzle.challengeNumber}`}
    >
      <figcaption className="flex items-center justify-between font-mono text-[10.5px] uppercase tracking-[0.16em] text-ash">
        <span>Today&rsquo;s maze</span>
        <span className="text-dim">9 &times; 9</span>
      </figcaption>

      <div className="blueprint-board my-3.5" aria-hidden="true">
        {puzzle.walls.map((isWall, cell) => (
          <span key={cell} className={`bp-cell${isWall ? ' bp-cell--wall' : ''}`}>
            {!isWall && cell === puzzle.start && <span className="bp-dot bp-dot--start" />}
            {!isWall && cell === puzzle.exit && <span className="bp-dot bp-dot--exit" />}
          </span>
        ))}
      </div>

      <div className="flex items-center gap-5 font-mono text-[10.5px] uppercase tracking-[0.14em] text-ash">
        <span className="flex items-center gap-2">
          <span className="inline-block h-2.5 w-2.5 rounded-full border-[1.5px] border-bone/50" />
          Start
        </span>
        <span className="flex items-center gap-2">
          <span className="inline-block h-2.5 w-2.5 rounded-full bg-lime" />
          Exit
        </span>
        <span className="ml-auto text-dim">{formatCompactDate(puzzle.dateKey)}</span>
      </div>
    </figure>
  );
}
