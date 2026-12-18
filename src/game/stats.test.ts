import { describe, expect, it } from 'vitest';
import { compareLeaderboardEntries, rankLeaderboard, toLeaderboardEntry, NullLeaderboardAdapter, type LeaderboardEntry } from './leaderboard';
import type { DailyResult } from './persistence';
import { computeStats } from './stats';

function result(dateKey: string, overrides: Partial<DailyResult> = {}): DailyResult {
  return {
    dateKey,
    challengeNumber: dateKey.replace(/-/g, ''),
    moves: 30,
    par: 28,
    extraMoves: 2,
    efficiency: 93,
    timeMs: 40_000,
    rating: 'excellent',
    completedAt: 1_800_000_000_000,
    gameVersion: 'gridlock-v1',
    ...overrides,
  };
}

function toRecord(list: DailyResult[]): Record<string, DailyResult> {
  return Object.fromEntries(list.map((r) => [r.dateKey, r]));
}

describe('computeStats', () => {
  it('returns empty, null-safe stats with no history', () => {
    const stats = computeStats({}, '2026-12-17');
    expect(stats).toEqual({
      currentStreak: 0,
      longestStreak: 0,
      totalSolved: 0,
      averageExtraMoves: null,
      bestEfficiency: null,
      averageEfficiency: null,
      personalBest: null,
      history: [],
      solvedToday: false,
    });
  });

  it('counts the current streak including today when today is solved', () => {
    const stats = computeStats(
      toRecord([result('2026-12-15'), result('2026-12-16'), result('2026-12-17')]),
      '2026-12-17',
    );
    expect(stats.currentStreak).toBe(3);
    expect(stats.longestStreak).toBe(3);
    expect(stats.totalSolved).toBe(3);
    expect(stats.solvedToday).toBe(true);
  });

  it('keeps the streak alive on a new day before today is solved', () => {
    const stats = computeStats(
      toRecord([result('2026-12-15'), result('2026-12-16')]),
      '2026-12-17',
    );
    expect(stats.solvedToday).toBe(false);
    expect(stats.currentStreak).toBe(2);
  });

  it('breaks the streak when a full day was missed', () => {
    const stats = computeStats(toRecord([result('2026-12-14'), result('2026-12-15')]), '2026-12-17');
    expect(stats.currentStreak).toBe(0);
    expect(stats.longestStreak).toBe(2);
  });

  it('tracks the longest streak across gaps and month boundaries', () => {
    const stats = computeStats(
      toRecord([
        result('2026-11-29'),
        result('2026-11-30'),
        result('2026-12-01'), // 3-day run across the month boundary
        result('2026-12-05'),
        result('2026-12-06'),
        result('2026-12-07'),
        result('2026-12-08'), // 4-day run
        result('2026-12-10'),
      ]),
      '2026-12-17',
    );
    expect(stats.longestStreak).toBe(4);
    expect(stats.currentStreak).toBe(0);
    expect(stats.totalSolved).toBe(8);
  });

  it('starts a streak of 1 when only today is solved', () => {
    const stats = computeStats(toRecord([result('2026-12-17')]), '2026-12-17');
    expect(stats.currentStreak).toBe(1);
    expect(stats.longestStreak).toBe(1);
  });

  it('ignores future-dated results when computing the current streak', () => {
    const stats = computeStats(
      toRecord([result('2026-12-17'), result('2026-12-18')]),
      '2026-12-17',
    );
    expect(stats.solvedToday).toBe(true);
    expect(stats.currentStreak).toBe(1);
    expect(stats.totalSolved).toBe(2);
  });

  it('computes averages, best efficiency and personal best (moves, then time)', () => {
    const stats = computeStats(
      toRecord([
        result('2026-12-13', { moves: 30, extraMoves: 2, efficiency: 93, timeMs: 50_000 }),
        result('2026-12-14', { moves: 30, extraMoves: 2, efficiency: 93, timeMs: 35_000 }),
        result('2026-12-15', { moves: 28, extraMoves: 0, efficiency: 100, timeMs: 44_000 }),
        result('2026-12-16', { moves: 36, extraMoves: 8, efficiency: 78, timeMs: 20_000 }),
      ]),
      '2026-12-17',
    );
    expect(stats.averageExtraMoves).toBe(3); // (2+2+0+8)/4
    expect(stats.bestEfficiency).toBe(100);
    expect(stats.averageEfficiency).toBe(91); // (93+93+100+78)/4 = 91
    expect(stats.personalBest?.dateKey).toBe('2026-12-15');
    expect(stats.personalBest?.moves).toBe(28);
  });

  it('breaks a personal-best tie by fastest time, then keeps the most recent', () => {
    const byTime = computeStats(
      toRecord([
        result('2026-12-14', { moves: 28, timeMs: 45_000 }),
        result('2026-12-15', { moves: 28, timeMs: 31_000 }),
        result('2026-12-16', { moves: 28, timeMs: 39_000 }),
      ]),
      '2026-12-17',
    );
    expect(byTime.personalBest?.dateKey).toBe('2026-12-15');

    const byDate = computeStats(
      toRecord([
        result('2026-12-14', { moves: 28, timeMs: 31_000 }),
        result('2026-12-15', { moves: 28, timeMs: 31_000 }),
      ]),
      '2026-12-17',
    );
    expect(byDate.personalBest?.dateKey).toBe('2026-12-15');
  });

  it('returns history newest first without mutating the input', () => {
    const record = toRecord([result('2026-12-15'), result('2026-12-17'), result('2026-12-16')]);
    const snapshot = JSON.stringify(record);
    const stats = computeStats(record, '2026-12-17');
    expect(stats.history.map((r) => r.dateKey)).toEqual(['2026-12-17', '2026-12-16', '2026-12-15']);
    expect(JSON.stringify(record)).toBe(snapshot);
  });

  it('rounds the average extra moves to one decimal', () => {
    const stats = computeStats(
      toRecord([
        result('2026-12-15', { extraMoves: 0 }),
        result('2026-12-16', { extraMoves: 1 }),
        result('2026-12-17', { extraMoves: 0 }),
      ]),
      '2026-12-17',
    );
    expect(stats.averageExtraMoves).toBe(0.3);
  });
});

describe('leaderboard seam', () => {
  const entry = (overrides: Partial<LeaderboardEntry> = {}): LeaderboardEntry => ({
    dateKey: '2026-12-17',
    playerId: 'gl_a',
    moves: 28,
    timeMs: 40_000,
    efficiency: 100,
    completedAt: 100,
    ...overrides,
  });

  it('ranks by fewest moves, then fastest time, then earliest completion', () => {
    const ranked = rankLeaderboard([
      entry({ playerId: 'slow', moves: 28, timeMs: 50_000 }),
      entry({ playerId: 'fast', moves: 28, timeMs: 30_000 }),
      entry({ playerId: 'fewest', moves: 26, timeMs: 99_000 }),
      entry({ playerId: 'tie-late', moves: 28, timeMs: 30_000, completedAt: 200 }),
      entry({ playerId: 'tie-early', moves: 28, timeMs: 30_000, completedAt: 50 }),
    ]);
    expect(ranked.map((r) => r.playerId)).toEqual(['fewest', 'tie-early', 'fast', 'tie-late', 'slow']);
    // The three identical 28-move / 30s runs share rank 2; the next distinct score is rank 5.
    expect(ranked.map((r) => r.rank)).toEqual([1, 2, 2, 2, 5]);
  });

  it('sorts without mutating the input', () => {
    const input = [entry({ playerId: 'b', moves: 30 }), entry({ playerId: 'a', moves: 28 })];
    const copy = [...input];
    rankLeaderboard(input);
    expect(input).toEqual(copy);
    expect(compareLeaderboardEntries(input[0], input[1])).toBeGreaterThan(0);
  });

  it('maps a daily result to a leaderboard entry', () => {
    const r = result('2026-12-17', { moves: 27, timeMs: 42_000, efficiency: 89, completedAt: 1234 });
    expect(toLeaderboardEntry(r, 'gl_x')).toEqual({
      dateKey: '2026-12-17',
      playerId: 'gl_x',
      moves: 27,
      timeMs: 42_000,
      efficiency: 89,
      completedAt: 1234,
    });
  });

  it('ships a no-op adapter for the MVP (no fake leaderboard data)', async () => {
    const adapter = new NullLeaderboardAdapter();
    await expect(adapter.submit(entry())).resolves.toBeUndefined();
    await expect(adapter.fetchDaily('2026-12-17')).resolves.toEqual([]);
  });
});
