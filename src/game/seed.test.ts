import { describe, expect, it } from 'vitest';
import {
  GAME_VERSION,
  addDays,
  challengeNumberFromDateKey,
  createRng,
  dateKeyToUtcMs,
  daysBetween,
  formatCompactDate,
  formatCountdown,
  formatLongDate,
  formatShortDate,
  msUntilNextPuzzle,
  seedForAttempt,
  seedForDate,
  todayDateKey,
  utcDateKey,
} from './seed';

describe('UTC date keys', () => {
  it('uses the UTC calendar day, not the local one', () => {
    // 2026-12-17T23:30:00Z is already the 18th in UTC+1 but still the 17th in UTC.
    expect(utcDateKey(new Date(Date.UTC(2026, 11, 17, 23, 30)))).toBe('2026-12-17');
    // 2026-12-18T00:00:00Z is the 18th everywhere in UTC.
    expect(utcDateKey(new Date(Date.UTC(2026, 11, 18, 0, 0, 0)))).toBe('2026-12-18');
  });

  it('rolls over exactly at 00:00 UTC', () => {
    expect(todayDateKey(new Date(Date.UTC(2026, 11, 17, 23, 59, 59, 999)))).toBe('2026-12-17');
    expect(todayDateKey(new Date(Date.UTC(2026, 11, 18, 0, 0, 0, 0)))).toBe('2026-12-18');
  });

  it('derives the public challenge number from the date', () => {
    expect(challengeNumberFromDateKey('2026-12-17')).toBe('20261217');
  });

  it('adds days across month, year and leap boundaries', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2028-02-28', 2)).toBe('2028-03-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(daysBetween('2026-12-17', '2026-12-24')).toBe(7);
  });

  it('counts down to the next 00:00 UTC', () => {
    const now = new Date(Date.UTC(2026, 11, 17, 23, 59, 30, 0));
    expect(msUntilNextPuzzle(now)).toBe(30_000);
    expect(formatCountdown(30_000)).toBe('00:00:30');
    expect(formatCountdown(msUntilNextPuzzle(now))).toBe('00:00:30');
    expect(formatCountdown(0)).toBe('00:00:00');

    const morning = new Date(Date.UTC(2026, 11, 17, 8, 5, 9));
    expect(msUntilNextPuzzle(morning)).toBe(15 * 3600_000 + 54 * 60_000 + 51_000);
    expect(formatCountdown(msUntilNextPuzzle(morning))).toBe('15:54:51');
  });

  it('formats dates in a locale-independent way', () => {
    expect(formatLongDate('2026-12-17')).toBe('Thursday, 17 December 2026');
    expect(formatShortDate('2026-12-17')).toBe('Thu, 17 Dec');
    expect(formatCompactDate('2026-12-17')).toBe('17 DEC 2026');
    expect(dateKeyToUtcMs('2026-12-17')).toBe(Date.UTC(2026, 11, 17));
  });
});

describe('seeded PRNG', () => {
  it('produces the same sequence for the same seed', () => {
    const a = createRng(123456);
    const b = createRng(123456);
    const seqA = Array.from({ length: 50 }, () => a.next());
    const seqB = Array.from({ length: 50 }, () => b.next());
    expect(seqA).toEqual(seqB);
  });

  it('produces different sequences for different seeds', () => {
    const a = Array.from({ length: 10 }, ((rng) => () => rng.next())(createRng(1)));
    const b = Array.from({ length: 10 }, ((rng) => () => rng.next())(createRng(2)));
    expect(a).not.toEqual(b);
  });

  it('stays within bounds and produces integers in range', () => {
    const rng = createRng(seedForDate('2026-12-17'));
    for (let i = 0; i < 2000; i++) {
      const value = rng.next();
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
      const iv = rng.int(7);
      expect(Number.isInteger(iv)).toBe(true);
      expect(iv).toBeGreaterThanOrEqual(0);
      expect(iv).toBeLessThan(7);
    }
  });

  it('shuffle is a permutation without mutating the input', () => {
    const input = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    const copy = [...input];
    const out = createRng(99).shuffle(input);
    expect(input).toEqual(copy);
    expect([...out].sort((x, y) => x - y)).toEqual(input);
  });
});

describe('daily seed', () => {
  it('is a 32-bit unsigned integer', () => {
    const seed = seedForDate('2026-12-17');
    expect(Number.isInteger(seed)).toBe(true);
    expect(seed).toBeGreaterThanOrEqual(0);
    expect(seed).toBeLessThan(2 ** 32);
  });

  it('is stable for the same date + game version and changes with either', () => {
    expect(seedForDate('2026-12-17')).toBe(seedForDate('2026-12-17'));
    expect(seedForDate('2026-12-17')).toBe(seedForDate('2026-12-17', GAME_VERSION));
    expect(seedForDate('2026-12-17')).not.toBe(seedForDate('2026-12-18'));
    expect(seedForDate('2026-12-17')).not.toBe(seedForDate('2026-12-17', 'gridlock-v2'));
  });

  it('gives unique seeds for consecutive days over 10 years', () => {
    const seeds = new Set<number>();
    let day = '2026-01-01';
    for (let i = 0; i < 3653; i++) {
      seeds.add(seedForDate(day));
      day = addDays(day, 1);
    }
    expect(seeds.size).toBe(3653);
  });

  it('derives distinct attempt seeds', () => {
    const base = seedForDate('2026-12-17');
    const attempts = new Set(Array.from({ length: 64 }, (_, i) => seedForAttempt(base, i)));
    expect(attempts.size).toBe(64);
    expect(seedForAttempt(base, 0)).not.toBe(base);
  });

  it('matches the published golden seed for 2026-12-17', () => {
    // Locks the seed derivation so every browser/device derives the same value.
    expect(seedForDate('2026-12-17')).toBe(1399491460);
    expect(createRng(1).next()).toBe(0.6270739405881613);
    expect(createRng(1).int(1000)).toBe(627);
  });
});
