import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { GameScreen } from './components/GameScreen';
import { HomeScreen } from './components/HomeScreen';
import { HowToPlayDialog } from './components/HowToPlayDialog';
import { ArrowLeftIcon, HelpIcon, StatsIcon } from './components/Icons';
import { WordmarkLockup } from './components/Logo';
import { ResultsScreen, type LastRun } from './components/ResultsScreen';
import { StatsScreen } from './components/StatsScreen';
import type { GameState } from './game/engine';
import {
  getActiveGame,
  getDefaultStorage,
  loadStore,
  recordOfficialResult,
  saveStore,
  setActiveGame,
  type ActiveGameSnapshot,
  type DailyResult,
  type PlayerStore,
} from './game/persistence';
import { generatePuzzleForDateKey } from './game/puzzle';
import { scoreRun } from './game/scoring';
import { todayDateKey } from './game/seed';
import { computeStats } from './game/stats';
import { useHashRoute } from './hooks/useHashRoute';
import { useNow } from './hooks/useNow';

export function App() {
  const [storage] = useState(getDefaultStorage);
  const [store, setStore] = useState<PlayerStore>(() => loadStore(storage));
  const storeRef = useRef(store);
  storeRef.current = store;

  /** Apply a store transition, keep the ref in sync and persist it. */
  const commit = useCallback(
    (next: PlayerStore) => {
      storeRef.current = next;
      setStore(next);
      saveStore(next, storage);
    },
    [storage],
  );

  const { route, navigate } = useHashRoute();
  const now = useNow(1000);
  const dateKey = todayDateKey(new Date(now));

  // The puzzle is a pure function of the UTC date: everyone gets the same maze.
  const puzzle = useMemo(() => generatePuzzleForDateKey(dateKey), [dateKey]);

  const official = store.results[dateKey] ?? null;
  const stats = useMemo(() => computeStats(store.results, dateKey), [store.results, dateKey]);
  const activeGame = getActiveGame(store, dateKey);

  const [helpOpen, setHelpOpen] = useState(false);
  const [lastRun, setLastRun] = useState<LastRun | null>(null);

  // A new puzzle unlocks at 00:00 UTC. Reset scroll on navigation and leave the
  // results screen if the day rolled over while it was open.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [route]);

  const previousDate = useRef(dateKey);
  useEffect(() => {
    if (previousDate.current === dateKey) return;
    previousDate.current = dateKey;
    if (route === 'results') navigate('home');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dateKey]);

  /* ---------------- game callbacks ---------------- */

  const handleSnapshot = useCallback(
    (snapshot: ActiveGameSnapshot) => {
      const prev = storeRef.current;
      if (prev.results[snapshot.dateKey]) return;
      commit(setActiveGame(prev, snapshot));
    },
    [commit],
  );

  const handleWin = useCallback(
    (state: GameState) => {
      const score = scoreRun({ moves: state.moves, par: puzzle.par, timeMs: state.elapsedMs });
      const result: DailyResult = {
        dateKey: puzzle.dateKey,
        challengeNumber: puzzle.challengeNumber,
        moves: score.moves,
        par: score.par,
        extraMoves: score.extraMoves,
        efficiency: score.efficiency,
        timeMs: score.timeMs,
        rating: score.rating.id,
        completedAt: Date.now(),
        gameVersion: puzzle.version,
      };
      // Only the first completion of the day is stored; replays are practice.
      const outcome = recordOfficialResult(storeRef.current, result);
      if (outcome.accepted) commit(outcome.store);
      setLastRun({ dateKey: puzzle.dateKey, score, accepted: outcome.accepted });
    },
    [commit, puzzle],
  );

  const goPlay = useCallback(() => navigate('play'), [navigate]);
  const goHome = useCallback(() => navigate('home'), [navigate]);
  const goResults = useCallback(() => navigate('results'), [navigate]);
  const goStats = useCallback(() => navigate('stats'), [navigate]);

  const topActionClass = 'btn btn-quiet h-11 px-3.5';

  return (
    <div className="page-bg flex min-h-dvh flex-col">
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between gap-3 px-5 pb-1 pt-5 sm:px-8 sm:pt-6">
        <div className="flex min-w-0 items-center gap-1.5">
          {(route === 'play' || route === 'stats') && (
            <button
              type="button"
              className="icon-btn !h-10 !w-10"
              aria-label="Back to home"
              onClick={goHome}
            >
              <ArrowLeftIcon size={18} />
            </button>
          )}
          <button
            type="button"
            onClick={goHome}
            aria-label="GRIDLOCK home"
            className="rounded-xl px-1.5 py-1.5 text-bone transition-colors hover:bg-bone/5"
          >
            <WordmarkLockup compact={route === 'play'} />
          </button>
          {route === 'play' && (
            <span className="ml-1.5 hidden font-mono text-[10.5px] uppercase tracking-[0.14em] text-ash sm:inline">
              No. {puzzle.challengeNumber}
            </span>
          )}
        </div>

        <nav className="flex flex-none items-center gap-1" aria-label="Utilities">
          <span className="hidden sm:inline-flex">
            <button type="button" className={topActionClass} onClick={() => setHelpOpen(true)}>
              <HelpIcon size={17} />
              How to play
            </button>
          </span>
          <span className="sm:hidden">
            <button
              type="button"
              className="icon-btn"
              aria-label="How to play"
              onClick={() => setHelpOpen(true)}
            >
              <HelpIcon size={18} />
            </button>
          </span>
          <button
            type="button"
            className="icon-btn"
            aria-label="Statistics"
            aria-current={route === 'stats' ? 'page' : undefined}
            onClick={goStats}
          >
            <StatsIcon size={18} />
          </button>
        </nav>
      </header>

      <main className="flex flex-1 flex-col">
        {route === 'home' && (
          <HomeScreen
            puzzle={puzzle}
            stats={stats}
            activeGame={activeGame}
            now={now}
            onPlay={goPlay}
            onViewResult={goResults}
          />
        )}

        {route === 'play' && (
          <GameScreen
            key={dateKey}
            puzzle={puzzle}
            initialSnapshot={activeGame}
            official={official}
            onSnapshot={handleSnapshot}
            onWin={handleWin}
            onFinish={goResults}
            onViewResult={goResults}
          />
        )}

        {route === 'results' && (
          <ResultsScreen
            puzzle={puzzle}
            official={official}
            lastRun={lastRun}
            now={now}
            onPlay={goPlay}
            onHome={goHome}
            onStats={goStats}
          />
        )}

        {route === 'stats' && <StatsScreen stats={stats} onPlay={goPlay} onHome={goHome} />}
      </main>

      {helpOpen && <HowToPlayDialog inGame={route === 'play'} onClose={() => setHelpOpen(false)} />}
    </div>
  );
}
