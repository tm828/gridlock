/**
 * Scoring: rating, efficiency, extra moves and formatting helpers.
 */

export type Rating = 'perfect' | 'excellent' | 'good' | 'completed';

export interface RatingInfo {
  id: Rating;
  label: string;
  description: string;
}

export const RATINGS: Record<Rating, RatingInfo> = {
  perfect: {
    id: 'perfect',
    label: 'Perfect',
    description: 'The optimal route. Not a single move wasted.',
  },
  excellent: {
    id: 'excellent',
    label: 'Excellent',
    description: 'Within a few moves of the perfect route.',
  },
  good: {
    id: 'good',
    label: 'Good',
    description: 'Maze solved. A tighter route is waiting tomorrow.',
  },
  completed: {
    id: 'completed',
    label: 'Completed',
    description: 'Three checkpoints collected and out the exit.',
  },
};

/** Rating thresholds expressed as moves above PAR. */
export const RATING_THRESHOLDS = {
  /** PAR + 0 */
  maxPerfectExtra: 0,
  /** PAR + 1..3 */
  maxExcellentExtra: 3,
  /** PAR + 4..7 */
  maxGoodExtra: 7,
} as const;

/** Moves above PAR (never negative; a valid run can never beat PAR). */
export function extraMoves(moves: number, par: number): number {
  return Math.max(0, moves - par);
}

/** Efficiency = (PAR / Actual Moves) * 100, rounded to a whole percentage. */
export function efficiencyPercent(moves: number, par: number): number {
  if (moves <= 0 || par <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((par / moves) * 100)));
}

export function ratingFor(moves: number, par: number): RatingInfo {
  const extra = extraMoves(moves, par);
  if (extra <= RATING_THRESHOLDS.maxPerfectExtra) return RATINGS.perfect;
  if (extra <= RATING_THRESHOLDS.maxExcellentExtra) return RATINGS.excellent;
  if (extra <= RATING_THRESHOLDS.maxGoodExtra) return RATINGS.good;
  return RATINGS.completed;
}

/** "00:42", "01:07", "12:05". Minutes are not wrapped at 60. */
export function formatTime(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export function formatMoves(moves: number): string {
  return `${moves} ${moves === 1 ? 'move' : 'moves'}`;
}

export function formatSigned(n: number): string {
  return n > 0 ? `+${n}` : `${n}`;
}

export interface ScoreBreakdown {
  moves: number;
  par: number;
  extraMoves: number;
  efficiency: number;
  timeMs: number;
  rating: RatingInfo;
}

export interface ScoreInput {
  moves: number;
  par: number;
  timeMs: number;
}

export function scoreRun(input: ScoreInput): ScoreBreakdown {
  const moves = Math.max(0, Math.floor(input.moves));
  const par = Math.max(0, Math.floor(input.par));
  const timeMs = Math.max(0, Math.round(input.timeMs));
  return {
    moves,
    par,
    extraMoves: extraMoves(moves, par),
    efficiency: efficiencyPercent(moves, par),
    timeMs,
    rating: ratingFor(moves, par),
  };
}

/* ------------------------------------------------------------------ */
/* Ranking                                                             */
/* ------------------------------------------------------------------ */

export interface RankableResult {
  moves: number;
  timeMs: number;
}

/**
 * Daily ranking order: fewest moves first, fastest completion time as the
 * tie-breaker.
 */
export function compareResults(a: RankableResult, b: RankableResult): number {
  if (a.moves !== b.moves) return a.moves - b.moves;
  if (a.timeMs !== b.timeMs) return a.timeMs - b.timeMs;
  return 0;
}

/** Returns a new array sorted by moves, then time. */
export function rankResults<T extends RankableResult>(results: readonly T[]): T[] {
  return [...results].sort(compareResults);
}
