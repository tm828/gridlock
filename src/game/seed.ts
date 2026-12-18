/**
 * Daily seed generation + UTC date helpers.
 *
 * Everything here is pure and uses only integer / IEEE-754 arithmetic, so the
 * same calendar day always yields the same seed on every device and browser.
 */

/** Bump this to force a fresh generation scheme for future puzzles. */
export const GAME_VERSION = 'gridlock-v1';
/** Bump when the generator output changes (used to invalidate cached puzzles). */
export const GENERATOR_VERSION = 1;

const MS_PER_DAY = 86_400_000;

/** Calendar day in UTC as "YYYY-MM-DD". */
export function utcDateKey(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function todayDateKey(now: Date = new Date()): string {
  return utcDateKey(now);
}

/** "2026-12-17" -> "20261217" (the public challenge number). */
export function challengeNumberFromDateKey(dateKey: string): string {
  return dateKey.replace(/-/g, '');
}

export function challengeNumberFor(date: Date): string {
  return challengeNumberFromDateKey(utcDateKey(date));
}

/** UTC midnight (ms) at the start of the given "YYYY-MM-DD" day. */
export function dateKeyToUtcMs(dateKey: string): number {
  const [y, m, d] = dateKey.split('-').map(Number);
  return Date.UTC(y!, m! - 1, d!);
}

export function dateKeyFromUtcMs(ms: number): string {
  return utcDateKey(new Date(ms));
}

export function addDays(dateKey: string, days: number): string {
  return dateKeyFromUtcMs(dateKeyToUtcMs(dateKey) + days * MS_PER_DAY);
}

/** Whole days between two date keys (b - a). */
export function daysBetween(a: string, b: string): number {
  return Math.round((dateKeyToUtcMs(b) - dateKeyToUtcMs(a)) / MS_PER_DAY);
}

/** Milliseconds until the next puzzle unlocks (next 00:00 UTC). */
export function msUntilNextPuzzle(now: Date = new Date()): number {
  const t = now.getTime();
  const nextMidnight = Math.floor(t / MS_PER_DAY) * MS_PER_DAY + MS_PER_DAY;
  return Math.max(0, nextMidnight - t);
}

/** "07:12:44" countdown formatting. */
export function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return [h, m, s].map((n) => String(n).padStart(2, '0')).join(':');
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

/** "Thursday, 17 December 2026" (UTC calendar date, locale-independent). */
export function formatLongDate(dateKey: string): string {
  const d = new Date(dateKeyToUtcMs(dateKey));
  return `${WEEKDAYS[d.getUTCDay()]}, ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/** "Thu, 17 Dec" */
export function formatShortDate(dateKey: string): string {
  const d = new Date(dateKeyToUtcMs(dateKey));
  return `${WEEKDAYS[d.getUTCDay()].slice(0, 3)}, ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()].slice(0, 3)}`;
}

/** "17 DEC 2026" */
export function formatCompactDate(dateKey: string): string {
  const d = new Date(dateKeyToUtcMs(dateKey));
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()].slice(0, 3).toUpperCase()} ${d.getUTCFullYear()}`;
}

/* ------------------------------------------------------------------ */
/* Hashing + PRNG                                                      */
/* ------------------------------------------------------------------ */

/**
 * xmur3 string hash — returns a generator of well-mixed 32-bit unsigned ints.
 * Used to turn a versioned date string into a seed and to derive sub-seeds.
 */
export function xmur3(str: string): () => number {
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  return () => {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    h ^= h >>> 16;
    return h >>> 0;
  };
}

/**
 * Deterministic 32-bit seed for a given day and game version.
 * Seed = hash("GRIDLOCK|" + gameVersion + "|" + dateKey).
 */
export function seedForDate(dateKey: string, gameVersion: string = GAME_VERSION): number {
  return xmur3(`GRIDLOCK|${gameVersion}|${dateKey}`)();
}

/** Derive the seed for the n-th generation attempt (attempt 0 is the primary). */
export function seedForAttempt(baseSeed: number, attempt: number): number {
  return xmur3(`GRIDLOCK|attempt|${baseSeed}|${attempt}`)();
}

/** Small, fast, fully deterministic PRNG (mulberry32). */
export interface Rng {
  /** Float in [0, 1). */
  next(): number;
  /** Integer in [0, maxExclusive). */
  int(maxExclusive: number): number;
  /** Fisher–Yates shuffle returning a new array. */
  shuffle<T>(items: readonly T[]): T[];
  pick<T>(items: readonly T[]): T;
}

export function createRng(seed: number): Rng {
  let a = seed >>> 0;
  const next = (): number => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (maxExclusive: number): number => Math.floor(next() * maxExclusive);
  return {
    next,
    int,
    shuffle<T>(items: readonly T[]): T[] {
      const out = items.slice();
      for (let i = out.length - 1; i > 0; i--) {
        const j = int(i + 1);
        const tmp = out[i]!;
        out[i] = out[j]!;
        out[j] = tmp;
      }
      return out;
    },
    pick<T>(items: readonly T[]): T {
      return items[int(items.length)]!;
    },
  };
}
