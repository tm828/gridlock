/**
 * Player statistics derived from the stored daily results.
 */

import type { DailyResult } from './persistence';
import { compareResults } from './scoring';
import { addDays, dateKeyToUtcMs } from './seed';

export interface PlayerStats {
  /** Consecutive solved days ending today (or yesterday if today is still open). */
  currentStreak: number;
  longestStreak: number;
  totalSolved: number;
  /** Mean moves above PAR, or null when nothing is solved yet. */
  averageExtraMoves: number | null;
  /** Best (max) efficiency percentage, or null. */
  bestEfficiency: number | null;
  /** Mean efficiency percentage, or null. */
  averageEfficiency: number | null;
  /** Best official result: fewest moves, then fastest time. */
  personalBest: DailyResult | null;
  /** Completed days, newest first. */
  history: DailyResult[];
  solvedToday: boolean;
}

function mean(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((sum, v) => sum + v, 0) / values.length;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

export function computeStats(
  results: Record<string, DailyResult>,
  todayKey: string,
): PlayerStats {
  const history = Object.values(results).sort((a, b) =>
    a.dateKey < b.dateKey ? 1 : a.dateKey > b.dateKey ? -1 : 0,
  );
  const solved = new Set(history.map((r) => r.dateKey));
  const totalSolved = history.length;

  // Longest streak over consecutive UTC days.
  let longestStreak = 0;
  let run = 0;
  let previousMs: number | null = null;
  for (const dateKey of [...solved].sort()) {
    const ms = dateKeyToUtcMs(dateKey);
    run = previousMs !== null && ms - previousMs === 86_400_000 ? run + 1 : 1;
    if (run > longestStreak) longestStreak = run;
    previousMs = ms;
  }

  // Current streak: count back from today, or from yesterday if today's maze
  // has not been solved yet (the streak is still alive until the day ends).
  const solvedToday = solved.has(todayKey);
  let cursor = solvedToday ? todayKey : addDays(todayKey, -1);
  let currentStreak = 0;
  while (solved.has(cursor)) {
    currentStreak += 1;
    cursor = addDays(cursor, -1);
  }

  const avgExtra = mean(history.map((r) => r.extraMoves));
  const avgEfficiency = mean(history.map((r) => r.efficiency));
  const bestEfficiency = totalSolved > 0 ? Math.max(...history.map((r) => r.efficiency)) : null;

  let personalBest: DailyResult | null = null;
  for (const result of history) {
    if (!personalBest || compareResults(result, personalBest) < 0) personalBest = result;
  }

  return {
    currentStreak,
    longestStreak,
    totalSolved,
    averageExtraMoves: avgExtra === null ? null : round1(avgExtra),
    bestEfficiency,
    averageEfficiency: avgEfficiency === null ? null : Math.round(avgEfficiency),
    personalBest,
    history,
    solvedToday,
  };
}
