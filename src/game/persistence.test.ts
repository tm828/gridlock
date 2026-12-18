import { describe, expect, it } from 'vitest';
import {
  STORAGE_KEY,
  clearActiveGame,
  createEmptyStore,
  createMemoryStorage,
  getActiveGame,
  getDefaultStorage,
  loadStore,
  parseStore,
  recordOfficialResult,
  resetStore,
  sanitizeResult,
  saveStore,
  setActiveGame,
  type ActiveGameSnapshot,
  type DailyResult,
  type StorageLike,
} from './persistence';

const DAY = '2026-12-17';

function makeResult(overrides: Partial<DailyResult> = {}): DailyResult {
  return {
    dateKey: DAY,
    challengeNumber: '20261217',
    moves: 30,
    par: 28,
    extraMoves: 2,
    efficiency: 93,
    timeMs: 42_000,
    rating: 'excellent',
    completedAt: 1_800_000_000_000,
    gameVersion: 'gridlock-v1',
    ...overrides,
  };
}

function makeSnapshot(overrides: Partial<ActiveGameSnapshot> = {}): ActiveGameSnapshot {
  return {
    dateKey: DAY,
    path: [0, 1],
    moves: 1,
    collected: 0,
    elapsedMs: 1500,
    started: true,
    status: 'playing',
    savedAt: 1_800_000_000_000,
    ...overrides,
  };
}

describe('store lifecycle', () => {
  it('creates an anonymous store with a persistent player id', () => {
    const store = createEmptyStore(1000);
    expect(store.version).toBe(1);
    expect(store.playerId).toMatch(/^gl_/);
    expect(store.createdAt).toBe(1000);
    expect(store.results).toEqual({});
    expect(store.active).toBeNull();
    expect(createEmptyStore(1000).playerId).not.toBe(store.playerId);
  });

  it('saves and loads through storage, keeping the same player id', () => {
    const storage = createMemoryStorage();
    const store = createEmptyStore(1000);
    expect(saveStore(store, storage)).toBe(true);
    expect(storage.getItem(STORAGE_KEY)).toBeTruthy();
    const loaded = loadStore(storage, 2000);
    expect(loaded.playerId).toBe(store.playerId);
    expect(loaded.createdAt).toBe(1000);
  });

  it('returns a fresh store for missing, corrupt or foreign-version data', () => {
    expect(loadStore(createMemoryStorage(), 500).results).toEqual({});
    const storage = createMemoryStorage();
    storage.setItem(STORAGE_KEY, '{not json');
    expect(loadStore(storage, 500).results).toEqual({});
    storage.setItem(STORAGE_KEY, JSON.stringify({ version: 99, playerId: 'gl_old', results: {} }));
    expect(loadStore(storage, 500).results).toEqual({});
    storage.setItem(STORAGE_KEY, JSON.stringify(null));
    expect(loadStore(storage, 500).results).toEqual({});
    storage.setItem(STORAGE_KEY, JSON.stringify('hello'));
    expect(loadStore(storage, 500).results).toEqual({});
  });

  it('keeps valid results and drops malformed ones on load', () => {
    const good = makeResult();
    const raw = JSON.stringify({
      version: 1,
      playerId: 'gl_player-1',
      createdAt: 10,
      results: {
        [DAY]: good,
        '2026-12-16': { ...good, dateKey: '2026-12-16', moves: -5 }, // negative moves
        '2026-12-15': { ...good, dateKey: 'not-a-date' },
        '2026-12-14': { ...good, dateKey: '2026-12-14', rating: 'amazing' },
        wrongKey: { ...good, dateKey: '2026-12-13' },
        '2026-12-12': null,
      },
      officialAttempts: { [DAY]: 5 },
    });
    const store = parseStore(raw, 100);
    expect(Object.keys(store.results)).toEqual([DAY]);
    expect(store.results[DAY]).toEqual(good);
    expect(store.playerId).toBe('gl_player-1');
    expect(store.officialAttempts[DAY]).toBe(1);
  });

  it('repairs a missing player id and createdAt', () => {
    const store = parseStore(JSON.stringify({ version: 1, results: {} }), 777);
    expect(store.playerId).toMatch(/^gl_/);
    expect(store.createdAt).toBe(777);
  });

  it('degrades gracefully when storage throws', () => {
    const broken: StorageLike = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('quota');
      },
      removeItem: () => undefined,
    };
    expect(loadStore(broken, 10).results).toEqual({});
    expect(saveStore(createEmptyStore(10), broken)).toBe(false);
    // Without a browser window, the default storage is an in-memory fallback.
    const fallback = getDefaultStorage();
    fallback.setItem('k', 'v');
    expect(fallback.getItem('k')).toBe('v');
    fallback.removeItem('k');
    expect(fallback.getItem('k')).toBeNull();
  });
});

describe('official results and anti-inflation', () => {
  it('records the first completion as official', () => {
    const store = createEmptyStore(1000);
    const { store: next, accepted, official } = recordOfficialResult(store, makeResult());
    expect(accepted).toBe(true);
    expect(official).toEqual(makeResult());
    expect(next.results[DAY]).toEqual(makeResult());
    expect(next.officialAttempts[DAY]).toBe(1);
  });

  it('refuses to overwrite the official result with a later, better attempt', () => {
    let store = createEmptyStore(1000);
    const first = makeResult({ moves: 30, extraMoves: 2, efficiency: 93 });
    store = recordOfficialResult(store, first).store;
    const snapshotOfFirst = JSON.stringify(store);

    // Ten replay completions, some "better", some slower: none may change anything.
    for (let attempt = 0; attempt < 10; attempt++) {
      const replay = makeResult({
        moves: 28 + attempt,
        extraMoves: attempt,
        efficiency: 100,
        timeMs: 1000,
        completedAt: 1_900_000_000_000 + attempt,
      });
      const outcome = recordOfficialResult(store, replay);
      expect(outcome.accepted).toBe(false);
      expect(outcome.official).toEqual(first);
      expect(outcome.store).toBe(store);
    }
    expect(JSON.stringify(store)).toBe(snapshotOfFirst);
    expect(store.officialAttempts[DAY]).toBe(1);
    expect(store.results[DAY]).toEqual(first);
  });

  it('tracks each day independently', () => {
    let store = createEmptyStore(1000);
    const day1 = recordOfficialResult(store, makeResult());
    store = day1.store;
    const day2 = recordOfficialResult(
      store,
      makeResult({ dateKey: '2026-12-18', challengeNumber: '20261218', moves: 28, extraMoves: 0, rating: 'perfect', efficiency: 100 }),
    );
    expect(day2.accepted).toBe(true);
    expect(Object.keys(day2.store.results)).toHaveLength(2);
    // Re-submitting day 1 is still rejected.
    expect(recordOfficialResult(day2.store, makeResult({ moves: 28, rating: 'perfect' })).accepted).toBe(false);
    expect(day2.store.results[DAY]?.moves).toBe(30);
  });

  it('rejects malformed results loudly', () => {
    const store = createEmptyStore(1000);
    expect(() => recordOfficialResult(store, makeResult({ moves: -1 }))).toThrow();
    expect(() => recordOfficialResult(store, makeResult({ dateKey: 'x' }))).toThrow();
    expect(sanitizeResult({ ...makeResult(), efficiency: 140 })?.efficiency).toBe(100);
    expect(sanitizeResult({ ...makeResult(), challengeNumber: '123' })).toBeNull();
    expect(sanitizeResult({ ...makeResult(), timeMs: Number.NaN })).toBeNull();
  });

  it('recording an official result clears the in-progress snapshot', () => {
    let store = createEmptyStore(1000);
    store = setActiveGame(store, makeSnapshot());
    expect(getActiveGame(store, DAY)).not.toBeNull();
    store = recordOfficialResult(store, makeResult()).store;
    expect(store.active).toBeNull();
    expect(getActiveGame(store, DAY)).toBeNull();
  });
});

describe('in-progress snapshots', () => {
  it('stores a snapshot only for the same, unsolved day', () => {
    let store = createEmptyStore(1000);
    store = setActiveGame(store, makeSnapshot());
    expect(getActiveGame(store, DAY)).toEqual(makeSnapshot());
    expect(getActiveGame(store, '2026-12-18')).toBeNull();
    expect(store.active?.dateKey).toBe(DAY);
  });

  it('does not store a snapshot once the day has an official result', () => {
    let store = createEmptyStore(1000);
    store = recordOfficialResult(store, makeResult()).store;
    store = setActiveGame(store, makeSnapshot({ dateKey: DAY }));
    expect(store.active).toBeNull();
  });

  it('clears snapshots by date', () => {
    let store = createEmptyStore(1000);
    store = setActiveGame(store, makeSnapshot());
    expect(clearActiveGame(store, '2026-12-18')).toBe(store);
    expect(clearActiveGame(store, DAY).active).toBeNull();
    expect(clearActiveGame(createEmptyStore(1)).active).toBeNull();
  });

  it('round-trips a snapshot through storage', () => {
    const storage = createMemoryStorage();
    let store = createEmptyStore(1000);
    store = setActiveGame(store, makeSnapshot({ path: [24, 25, 34], moves: 2, collected: 1 }));
    saveStore(store, storage);
    const loaded = loadStore(storage, 5000);
    expect(loaded.active?.path).toEqual([24, 25, 34]);
    expect(loaded.active?.moves).toBe(2);
    expect(loaded.active?.collected).toBe(1);
  });

  it('drops invalid active snapshots (bad date, negative elapsed, result already exists)', () => {
    const base = { version: 1, playerId: 'gl_test', createdAt: 1, results: {} };
    expect(parseStore(JSON.stringify({ ...base, active: { ...makeSnapshot(), dateKey: 'nope' } })).active).toBeNull();
    expect(parseStore(JSON.stringify({ ...base, active: { ...makeSnapshot(), elapsedMs: -1 } })).active).toBeNull();
    expect(parseStore(JSON.stringify({ ...base, active: { ...makeSnapshot(), path: [0, 999] } })).active).toBeNull();
    const solved = { ...base, results: { [DAY]: makeResult() } };
    expect(parseStore(JSON.stringify({ ...solved, active: makeSnapshot() })).active).toBeNull();
  });

  it('resetStore wipes progress but keeps the anonymous player id', () => {
    const store = recordOfficialResult(createEmptyStore(1000), makeResult()).store;
    const reset = resetStore(store, 2000);
    expect(reset.playerId).toBe(store.playerId);
    expect(reset.results).toEqual({});
    expect(reset.createdAt).toBe(2000);
  });
});
