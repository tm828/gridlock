import { describe, expect, it } from 'vitest';
import {
  RATINGS,
  compareResults,
  efficiencyPercent,
  extraMoves,
  formatMoves,
  formatSigned,
  formatTime,
  rankResults,
  ratingFor,
  scoreRun,
} from './scoring';

describe('rating', () => {
  it('is Perfect for exactly PAR', () => {
    expect(ratingFor(30, 30).id).toBe('perfect');
  });

  it('is Excellent for PAR + 1..3', () => {
    expect(ratingFor(31, 30).id).toBe('excellent');
    expect(ratingFor(32, 30).id).toBe('excellent');
    expect(ratingFor(33, 30).id).toBe('excellent');
  });

  it('is Good for PAR + 4..7', () => {
    expect(ratingFor(34, 30).id).toBe('good');
    expect(ratingFor(37, 30).id).toBe('good');
  });

  it('is Completed for more than 7 moves above PAR', () => {
    expect(ratingFor(38, 30).id).toBe('completed');
    expect(ratingFor(120, 30).id).toBe('completed');
  });

  it('exposes human labels and descriptions for every rating', () => {
    expect(RATINGS.perfect.label).toBe('Perfect');
    expect(RATINGS.excellent.label).toBe('Excellent');
    expect(RATINGS.good.label).toBe('Good');
    expect(RATINGS.completed.label).toBe('Completed');
    for (const info of Object.values(RATINGS)) expect(info.description.length).toBeGreaterThan(10);
  });

  it('counts moves above PAR and never goes negative', () => {
    expect(extraMoves(27, 24)).toBe(3);
    expect(extraMoves(24, 24)).toBe(0);
    expect(extraMoves(20, 24)).toBe(0);
  });
});

describe('efficiency', () => {
  it('uses (PAR / Actual Moves) * 100 rounded to a whole percent', () => {
    expect(efficiencyPercent(27, 24)).toBe(89);
    expect(efficiencyPercent(24, 24)).toBe(100);
    expect(efficiencyPercent(48, 24)).toBe(50);
    expect(efficiencyPercent(30, 30)).toBe(100);
    expect(efficiencyPercent(34, 30)).toBe(88);
    expect(efficiencyPercent(40, 30)).toBe(75);
  });

  it('handles degenerate inputs safely', () => {
    expect(efficiencyPercent(0, 24)).toBe(0);
    expect(efficiencyPercent(-3, 24)).toBe(0);
    expect(efficiencyPercent(10, 0)).toBe(0);
    expect(efficiencyPercent(20, 24)).toBe(100); // clamped: cannot beat 100%
  });
});

describe('formatting', () => {
  it('formats time as mm:ss', () => {
    expect(formatTime(0)).toBe('00:00');
    expect(formatTime(999)).toBe('00:00');
    expect(formatTime(42_000)).toBe('00:42');
    expect(formatTime(42_999)).toBe('00:42');
    expect(formatTime(61_000)).toBe('01:01');
    expect(formatTime(3_599_000)).toBe('59:59');
    expect(formatTime(3_600_000)).toBe('60:00');
  });

  it('formats moves and signed numbers', () => {
    expect(formatMoves(1)).toBe('1 move');
    expect(formatMoves(27)).toBe('27 moves');
    expect(formatSigned(0)).toBe('0');
    expect(formatSigned(3)).toBe('+3');
    expect(formatSigned(-2)).toBe('-2');
  });
});

describe('scoreRun', () => {
  it('bundles moves, PAR, extra moves, efficiency, time and rating', () => {
    const score = scoreRun({ moves: 27, par: 24, timeMs: 42_000 });
    expect(score).toMatchObject({
      moves: 27,
      par: 24,
      extraMoves: 3,
      efficiency: 89,
      timeMs: 42_000,
    });
    expect(score.rating.id).toBe('excellent');
  });

  it('handles a perfect run', () => {
    const score = scoreRun({ moves: 24, par: 24, timeMs: 31_500 });
    expect(score.extraMoves).toBe(0);
    expect(score.efficiency).toBe(100);
    expect(score.rating.id).toBe('perfect');
  });
});

describe('ranking', () => {
  it('orders by fewest moves, then fastest time', () => {
    const results = [
      { name: 'slow-perfect', moves: 24, timeMs: 90_000 },
      { name: 'fast-good', moves: 28, timeMs: 20_000 },
      { name: 'fast-perfect', moves: 24, timeMs: 40_000 },
      { name: 'fast-excellent', moves: 26, timeMs: 10_000 },
      { name: 'slow-excellent', moves: 26, timeMs: 50_000 },
    ];
    expect(rankResults(results).map((r) => r.name)).toEqual([
      'fast-perfect',
      'slow-perfect',
      'fast-excellent',
      'slow-excellent',
      'fast-good',
    ]);
  });

  it('compareResults returns 0 for identical scores and does not mutate input', () => {
    expect(compareResults({ moves: 24, timeMs: 1000 }, { moves: 24, timeMs: 1000 })).toBe(0);
    const input = [
      { moves: 26, timeMs: 5 },
      { moves: 24, timeMs: 9 },
    ];
    const copy = [...input];
    rankResults(input);
    expect(input).toEqual(copy);
  });
});
