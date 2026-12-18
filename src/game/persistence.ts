/**
 * Local persistence (localStorage) for the MVP.
 *
 * All player state lives under one versioned key. Every read is defensive:
 * corrupt or partial data is discarded rather than crashing the game, and a
 * missing localStorage (private mode, blocked cookies) falls back to memory.
 *
 * Anti-inflation rule: recordOfficialResult() stores the FIRST completed
 * attempt for a date and refuses every later submission for that date.
 */

import type { GameSnapshot } from './engine';
import type { Rating } from './scoring';
import { GAME_VERSION } from './seed';

export const STORAGE_KEY = 'gridlock:v1:player';
export const STORE_VERSION = 1;

export interface DailyResult {
  dateKey: string;
  challengeNumber: string;
  moves: number;
  par: number;
  extraMoves: number;
  efficiency: number;
  timeMs: number;
  rating: Rating;
  /** Epoch ms when the official attempt was completed. */
  completedAt: number;
  gameVersion: string;
}

export interface ActiveGameSnapshot extends GameSnapshot {
  dateKey: string;
  savedAt: number;
}

export interface PlayerStore {
  version: number;
  /** Persistent anonymous player id (not an account). */
  playerId: string;
  createdAt: number;
  /** Official results keyed by UTC date key ("YYYY-MM-DD"). */
  results: Record<string, DailyResult>;
  /** Number of accepted official submissions per date (always 1 once set). */
  officialAttempts: Record<string, number>;
  /** In-progress run for the current date, if any. */
  active: ActiveGameSnapshot | null;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** In-memory storage with the same surface as localStorage. */
export function createMemoryStorage(): StorageLike {
  const data = new Map<string, string>();
  return {
    getItem: (key) => (data.has(key) ? data.get(key)! : null),
    setItem: (key, value) => {
      data.set(key, String(value));
    },
    removeItem: (key) => {
      data.delete(key);
    },
  };
}

/** localStorage when usable, otherwise an in-memory fallback. */
export function getDefaultStorage(): StorageLike {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const probe = '__gridlock_probe__';
      window.localStorage.setItem(probe, '1');
      window.localStorage.removeItem(probe);
      return window.localStorage;
    }
  } catch {
    // Access denied or storage full — fall through to memory.
  }
  return createMemoryStorage();
}

export function createPlayerId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return `gl_${crypto.randomUUID()}`;
    }
  } catch {
    // ignore and fall through
  }
  const rand = Math.floor(Math.random() * 0xffffffff)
    .toString(16)
    .padStart(8, '0');
  return `gl_${Date.now().toString(36)}${rand}`;
}

export function createEmptyStore(now: number = Date.now(), playerId: string = createPlayerId()): PlayerStore {
  return {
    version: STORE_VERSION,
    playerId,
    createdAt: now,
    results: {},
    officialAttempts: {},
    active: null,
  };
}

const RATINGS: readonly Rating[] = ['perfect', 'excellent', 'good', 'completed'];
const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

function isFiniteNonNegative(n: unknown): n is number {
  return typeof n === 'number' && Number.isFinite(n) && n >= 0;
}

/** Validate + normalise a stored daily result. Returns null when unusable. */
export function sanitizeResult(raw: unknown): DailyResult | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.dateKey !== 'string' || !DATE_KEY_RE.test(r.dateKey)) return null;
  if (typeof r.challengeNumber !== 'string' || !/^\d{8}$/.test(r.challengeNumber)) return null;
  if (!isFiniteNonNegative(r.moves) || !isFiniteNonNegative(r.par)) return null;
  if (!isFiniteNonNegative(r.timeMs) || !isFiniteNonNegative(r.extraMoves)) return null;
  if (!isFiniteNonNegative(r.efficiency) || !isFiniteNonNegative(r.completedAt)) return null;
  if (!isFiniteNonNegative(r.moves) || Math.floor(r.moves) !== r.moves) return null;
  if (!RATINGS.includes(r.rating as Rating)) return null;
  return {
    dateKey: r.dateKey,
    challengeNumber: r.challengeNumber,
    moves: r.moves,
    par: Math.floor(r.par),
    extraMoves: Math.floor(r.extraMoves),
    efficiency: Math.min(100, Math.round(r.efficiency)),
    timeMs: Math.round(r.timeMs),
    rating: r.rating as Rating,
    completedAt: r.completedAt,
    gameVersion: typeof r.gameVersion === 'string' ? r.gameVersion : GAME_VERSION,
  };
}

/** Parse a serialized store, repairing or discarding anything invalid. */
export function parseStore(raw: string | null, now: number = Date.now()): PlayerStore {
  if (!raw) return createEmptyStore(now);
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return createEmptyStore(now);
  }
  if (typeof parsed !== 'object' || parsed === null) return createEmptyStore(now);
  const p = parsed as Record<string, unknown>;
  if (p.version !== STORE_VERSION) return createEmptyStore(now);

  const playerId =
    typeof p.playerId === 'string' && p.playerId.length >= 4 && p.playerId.length <= 80
      ? p.playerId
      : createPlayerId();
  const createdAt = isFiniteNonNegative(p.createdAt) ? p.createdAt : now;

  const results: Record<string, DailyResult> = {};
  if (typeof p.results === 'object' && p.results !== null) {
    for (const [key, value] of Object.entries(p.results as Record<string, unknown>)) {
      const sanitized = sanitizeResult(value);
      if (sanitized && sanitized.dateKey === key && DATE_KEY_RE.test(key)) {
        results[key] = sanitized;
      }
    }
  }

  const officialAttempts: Record<string, number> = {};
  for (const key of Object.keys(results)) officialAttempts[key] = 1;

  let active: ActiveGameSnapshot | null = null;
  if (typeof p.active === 'object' && p.active !== null) {
    const a = p.active as Record<string, unknown>;
    if (
      typeof a.dateKey === 'string' &&
      DATE_KEY_RE.test(a.dateKey) &&
      !results[a.dateKey] &&
      Array.isArray(a.path) &&
      a.path.every((c) => typeof c === 'number' && Number.isInteger(c) && c >= 0 && c < 81) &&
      isFiniteNonNegative(a.elapsedMs)
    ) {
      active = {
        dateKey: a.dateKey,
        path: a.path as number[],
        moves: isFiniteNonNegative(a.moves) ? Math.floor(a.moves) : 0,
        collected: isFiniteNonNegative(a.collected) ? Math.min(3, Math.floor(a.collected)) : 0,
        elapsedMs: a.elapsedMs,
        started: a.started === true,
        status: 'playing',
        savedAt: isFiniteNonNegative(a.savedAt) ? a.savedAt : now,
      };
    }
  }

  return { version: STORE_VERSION, playerId, createdAt, results, officialAttempts, active };
}

export function loadStore(storage: StorageLike, now: number = Date.now()): PlayerStore {
  try {
    return parseStore(storage.getItem(STORAGE_KEY), now);
  } catch {
    return createEmptyStore(now);
  }
}

/** Persist the store. Returns false when the write failed (quota, blocked). */
export function saveStore(store: PlayerStore, storage: StorageLike): boolean {
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(store));
    return true;
  } catch {
    return false;
  }
}

export interface RecordResultOutcome {
  store: PlayerStore;
  /** True when this attempt became the official daily result. */
  accepted: boolean;
  /** The official result on record for that date after the call. */
  official: DailyResult;
}

/**
 * Record a completed attempt. Only the first completion for a date counts;
 * later attempts (replays) are rejected and leave the store untouched.
 */
export function recordOfficialResult(store: PlayerStore, result: DailyResult): RecordResultOutcome {
  const clean = sanitizeResult(result);
  if (!clean) throw new Error('recordOfficialResult: invalid result');
  const existing = store.results[clean.dateKey];
  if (existing) {
    return { store, accepted: false, official: existing };
  }
  const next: PlayerStore = {
    ...store,
    results: { ...store.results, [clean.dateKey]: clean },
    officialAttempts: { ...store.officialAttempts, [clean.dateKey]: 1 },
    active: null,
  };
  return { store: next, accepted: true, official: clean };
}

/** Save the in-progress run for a date (ignored when a result already exists). */
export function setActiveGame(store: PlayerStore, snapshot: ActiveGameSnapshot): PlayerStore {
  if (store.results[snapshot.dateKey]) return { ...store, active: null };
  return { ...store, active: snapshot };
}

export function clearActiveGame(store: PlayerStore, dateKey?: string): PlayerStore {
  if (!store.active) return store;
  if (dateKey && store.active.dateKey !== dateKey) return store;
  return { ...store, active: null };
}

/** The active game for a date, or null when there is none or it is stale. */
export function getActiveGame(store: PlayerStore, dateKey: string): ActiveGameSnapshot | null {
  const active = store.active;
  if (!active) return null;
  if (active.dateKey !== dateKey) return null;
  if (store.results[dateKey]) return null;
  return active;
}

/** Reset all local progress (keeps a fresh player id). Not exposed in the MVP UI. */
export function resetStore(store: PlayerStore, now: number = Date.now()): PlayerStore {
  return createEmptyStore(now, store.playerId);
}
