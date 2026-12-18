/**
 * Leaderboard seam for a future global ranking.
 *
 * The MVP has NO leaderboard and stores everything locally — nothing here
 * fakes one. When a backend is added, implement `LeaderboardAdapter` with a
 * Supabase table (or any API) and call it from the result-recording flow.
 *
 * Suggested Supabase table:
 *
 *   create table daily_results (
 *     date_key       text not null,
 *     player_id      uuid not null references auth.users(id),
 *     moves          int  not null check (moves > 0),
 *     time_ms        int  not null check (time_ms >= 0),
 *     efficiency     int  not null check (efficiency between 0 and 100),
 *     completed_at   timestamptz not null default now(),
 *     primary key (date_key, player_id)
 *   );
 *
 *   -- `player_id` as part of the primary key makes the FIRST submission for a
 *   -- day the only one that can be stored (insert ... on conflict do nothing).
 *   -- Ranking query: order by moves asc, time_ms asc limit N.
 */

import type { DailyResult } from './persistence';
import { compareResults } from './scoring';

export interface LeaderboardEntry {
  dateKey: string;
  playerId: string;
  moves: number;
  timeMs: number;
  efficiency: number;
  completedAt: number;
}

export interface RankedEntry extends LeaderboardEntry {
  /** 1-based position; ties (same moves and time) share the lower rank. */
  rank: number;
}

export interface LeaderboardAdapter {
  /** Submit a completed run. Must be idempotent per (dateKey, playerId). */
  submit(entry: LeaderboardEntry): Promise<void>;
  /** Entries for one day, already ordered by moves then time. */
  fetchDaily(dateKey: string, limit?: number): Promise<LeaderboardEntry[]>;
}

/** Sort: fewest moves first, fastest time breaks ties, earliest finish next. */
export function compareLeaderboardEntries(a: LeaderboardEntry, b: LeaderboardEntry): number {
  const byScore = compareResults(a, b);
  if (byScore !== 0) return byScore;
  return a.completedAt - b.completedAt;
}

/** Sort entries and attach 1-based ranks (ties share a rank). */
export function rankLeaderboard(entries: readonly LeaderboardEntry[]): RankedEntry[] {
  const sorted = [...entries].sort(compareLeaderboardEntries);
  const ranked: RankedEntry[] = [];
  for (let i = 0; i < sorted.length; i++) {
    const prev = ranked[i - 1];
    const entry = sorted[i];
    const tied = prev && prev.moves === entry.moves && prev.timeMs === entry.timeMs;
    ranked.push({ ...entry, rank: tied ? prev.rank : i + 1 });
  }
  return ranked;
}

export function toLeaderboardEntry(result: DailyResult, playerId: string): LeaderboardEntry {
  return {
    dateKey: result.dateKey,
    playerId,
    moves: result.moves,
    timeMs: result.timeMs,
    efficiency: result.efficiency,
    completedAt: result.completedAt,
  };
}

/** No-op adapter used by the MVP (there is no global ranking yet). */
export class NullLeaderboardAdapter implements LeaderboardAdapter {
  async submit(_entry: LeaderboardEntry): Promise<void> {
    // Intentionally empty: the MVP does not submit anywhere.
  }

  async fetchDaily(_dateKey: string, _limit?: number): Promise<LeaderboardEntry[]> {
    return [];
  }
}
