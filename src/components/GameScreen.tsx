import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  bankTime,
  createGame,
  isExitOpen,
  liveElapsed,
  move,
  moveToCell,
  restart,
  restoreGame,
  resumeTimer,
  snapshotGame,
  undo,
  type Direction,
  type GameState,
} from '../game/engine';
import type { ActiveGameSnapshot, DailyResult } from '../game/persistence';
import { formatTime } from '../game/scoring';
import { CHECKPOINT_COUNT, type Cell, type Puzzle } from '../game/types';
import { useNow } from '../hooks/useNow';
import { Board } from './Board';
import { Dialog } from './Dialog';
import {
  ArrowDownIcon,
  ArrowLeftIcon,
  ArrowRightIcon,
  ArrowUpIcon,
  ExitIcon,
  RestartIcon,
  UndoIcon,
} from './Icons';

interface GameScreenProps {
  puzzle: Puzzle;
  /** Snapshot of today's unfinished run, if any. */
  initialSnapshot: ActiveGameSnapshot | null;
  /** Today's official result, if the maze has already been completed. */
  official: DailyResult | null;
  onSnapshot: (snapshot: ActiveGameSnapshot) => void;
  onWin: (state: GameState) => void;
  onFinish: () => void;
  onViewResult: () => void;
}

/** How long the win animation plays before the results screen slides in. */
const WIN_DELAY_MS = 1150;

const DIRECTION_KEYS: Record<string, Direction> = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
  w: 'up',
  a: 'left',
  s: 'down',
  d: 'right',
  W: 'up',
  A: 'left',
  S: 'down',
  D: 'right',
};

function keyHintLabel(key: string): string {
  return key.toUpperCase();
}

/** Isolated ticking clock so the rest of the board does not re-render every tick. */
function LiveTime({ state }: { state: GameState }) {
  const now = useNow(200);
  return <>{formatTime(liveElapsed(state, now))}</>;
}

export function GameScreen({
  puzzle,
  initialSnapshot,
  official,
  onSnapshot,
  onWin,
  onFinish,
  onViewResult,
}: GameScreenProps) {
  const [state, setState] = useState<GameState>(() => {
    if (!initialSnapshot) return createGame(puzzle);
    return restoreGame(puzzle, initialSnapshot, Date.now());
  });

  const stateRef = useRef(state);
  stateRef.current = state;

  const [confirmRestart, setConfirmRestart] = useState(false);

  const won = state.status === 'won';
  const exitOpen = isExitOpen(state);
  const canUndo = !won && state.path.length > 1;
  const practice = official !== null;

  /* ---------------- actions ---------------- */

  const persist = useCallback(
    (next: GameState, now: number) => {
      if (next.status !== 'playing') return;
      const banked = bankTime(next, now);
      onSnapshot({
        dateKey: puzzle.dateKey,
        ...snapshotGame(banked),
        savedAt: now,
      });
    },
    [onSnapshot, puzzle.dateKey],
  );

  const act = useCallback(
    (transition: (prev: GameState, now: number) => GameState) => {
      const now = Date.now();
      const prev = stateRef.current;
      const next = transition(prev, now);
      if (next === prev) return;
      stateRef.current = next;
      setState(next);
      const type = next.event.type;
      if (
        type === 'moved' ||
        type === 'checkpoint' ||
        type === 'exit-locked' ||
        type === 'undo' ||
        type === 'restart'
      ) {
        persist(next, now);
      }
    },
    [persist],
  );

  const handleMove = useCallback(
    (direction: Direction) => {
      act((prev, now) => move(prev, puzzle, direction, now));
    },
    [act, puzzle],
  );

  const handleCellTap = useCallback(
    (cell: Cell) => {
      act((prev, now) => moveToCell(prev, puzzle, cell, now));
    },
    [act, puzzle],
  );

  const handleUndo = useCallback(() => {
    act((prev) => {
      if (prev.status !== 'playing' || prev.path.length <= 1) return prev;
      return undo(prev, puzzle);
    });
  }, [act, puzzle]);

  const requestRestart = useCallback(() => {
    const prev = stateRef.current;
    if (prev.status !== 'playing') return;
    if (prev.moves === 0) return; // nothing to reset
    setConfirmRestart(true);
  }, []);

  const confirmRestartNow = useCallback(() => {
    setConfirmRestart(false);
    act((prev) => {
      if (prev.status !== 'playing') return prev;
      return restart(prev, puzzle);
    });
  }, [act, puzzle]);

  /* ---------------- win handling ---------------- */

  const winHandled = useRef(false);
  const finishTimer = useRef<number | null>(null);
  const onWinRef = useRef(onWin);
  onWinRef.current = onWin;
  const onFinishRef = useRef(onFinish);
  onFinishRef.current = onFinish;

  useEffect(() => {
    if (state.status !== 'won' || winHandled.current) return;
    winHandled.current = true;
    onWinRef.current(state);
    finishTimer.current = window.setTimeout(() => {
      finishTimer.current = null;
      onFinishRef.current();
    }, WIN_DELAY_MS);
  }, [state]);

  useEffect(
    () => () => {
      if (finishTimer.current !== null) window.clearTimeout(finishTimer.current);
    },
    [],
  );

  /* ---------------- pause when the tab is hidden ---------------- */

  useEffect(() => {
    const onVisibility = () => {
      const current = stateRef.current;
      if (current.status !== 'playing') return;
      if (document.hidden) {
        const now = Date.now();
        const banked = bankTime(current, now);
        if (banked === current) return;
        stateRef.current = banked;
        setState(banked);
        persist(banked, now);
      } else {
        const now = Date.now();
        const resumed = resumeTimer(current, now);
        if (resumed === current) return;
        stateRef.current = resumed;
        setState(resumed);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [persist]);

  /* ---------------- keyboard controls ---------------- */

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return;
      }
      // Dialogs own the keyboard while they are open.
      if (document.querySelector('[role="dialog"]')) return;

      const direction = DIRECTION_KEYS[event.key];
      if (direction) {
        event.preventDefault();
        handleMove(direction);
        return;
      }
      if (event.key === 'z' || event.key === 'Z') {
        event.preventDefault();
        handleUndo();
        return;
      }
      if (event.key === 'r' || event.key === 'R') {
        event.preventDefault();
        requestRestart();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleMove, handleUndo, requestRestart]);

  /* ---------------- announcements ---------------- */

  const announcement = useMemo(() => {
    const e = state.event;
    switch (e.type) {
      case 'checkpoint':
        return `Checkpoint ${e.checkpointIndex + 1} of ${CHECKPOINT_COUNT} collected.`;
      case 'exit-locked':
        return 'Exit locked. Collect all three checkpoints first.';
      case 'won':
        return `Maze complete in ${state.moves} moves.`;
      case 'undo':
        return 'Stepped back one tile. Moves are not refunded.';
      case 'undo-none':
        return 'Already at the start tile.';
      case 'restart':
        return 'Run restarted.';
      default:
        return '';
    }
  }, [state.event, state.moves]);

  const csNodes = useMemo(() => Array.from({ length: CHECKPOINT_COUNT }, (_, i) => i), []);

  return (
    <div className="screen mx-auto flex w-full max-w-6xl flex-1 flex-col px-5 pb-8 pt-5 sm:px-8 sm:pt-8">
      {/* Screen-reader live region for game events */}
      <p className="sr-only" role="status" aria-live="polite">
        {announcement}
      </p>

      {practice && official && !won && (
        <div
          data-testid="practice-banner"
          className="mx-auto mb-4 flex w-full max-w-[34rem] flex-wrap items-center justify-between gap-x-4 gap-y-1.5 rounded-2xl border border-line bg-ink-2 px-4 py-3"
        >
          <p className="text-[0.8125rem] leading-snug text-ash">
            <span className="font-semibold text-bone">Practice mode.</span> Today&rsquo;s official score of{' '}
            <span className="num text-bone">{official.moves}</span> moves is locked in.
          </p>
          <button type="button" className="btn btn-quiet h-8 px-2.5 text-[0.8125rem] font-semibold text-bone" onClick={onViewResult}>
            View result
          </button>
        </div>
      )}

      <div className="game-board-area flex flex-1 flex-col justify-center">
        {/* HUD ------------------------------------------------------------ */}
        <div className="mb-4 flex items-end justify-between gap-2 sm:mb-5 sm:gap-3">
          <div className="min-w-0">
            <div className="metric-label whitespace-nowrap">Moves</div>
            <div className="mt-1.5 flex items-baseline gap-1.5 sm:gap-2">
              <span
                key={state.moves}
                data-testid="moves"
                className="num metric-pop inline-block text-[1.75rem] leading-none sm:text-[2.6rem]"
              >
                {state.moves}
              </span>
              <span className="whitespace-nowrap font-mono text-[9.5px] font-medium uppercase tracking-[0.08em] text-dim sm:text-[10.5px] sm:tracking-[0.12em]">
                PAR {puzzle.par}
              </span>
            </div>
          </div>

          <div className="flex-none text-center">
            <div className="metric-label whitespace-nowrap">Time</div>
            <div
              data-testid="timer"
              className="num mt-1.5 whitespace-nowrap text-[1.75rem] leading-none tabular-nums sm:text-[2.6rem]"
            >
              <LiveTime state={state} />
            </div>
          </div>

          <div className="flex flex-none flex-col items-end">
            <div className="metric-label whitespace-nowrap">Checkpoints</div>
            <div
              className="cp-track mt-3"
              role="img"
              aria-label={`${state.collected} of ${CHECKPOINT_COUNT} checkpoints collected${exitOpen ? ', exit unlocked' : ''}`}
            >
              {csNodes.map((index) => {
                const done = state.collected > index;
                const next = state.collected === index && !won;
                return (
                  <span key={index} className="flex items-center">
                    {index > 0 && <span className="cp-link" data-done={state.collected > index} aria-hidden="true" />}
                    <span
                      key={`${index}-${done}`}
                      className={`cp-node${done ? ' cp-node--pop' : ''}`}
                      data-state={done ? 'done' : next ? 'next' : 'locked'}
                      aria-hidden="true"
                    >
                      {index + 1}
                    </span>
                  </span>
                );
              })}
              <span className="cp-link" data-done={exitOpen} aria-hidden="true" />
              <span className="cp-node" data-state={exitOpen ? 'next' : 'locked'} data-exit="true" aria-hidden="true">
                <ExitIcon size={14} />
              </span>
            </div>
          </div>
        </div>

        {/* Board ---------------------------------------------------------- */}
        <Board
          puzzle={puzzle}
          state={state}
          interactive={!won && !confirmRestart}
          onCellTap={handleCellTap}
          onSwipe={handleMove}
        />

        {/* Controls ------------------------------------------------------- */}
        <div className="mt-4 flex items-center justify-center gap-2.5 sm:mt-5">
          <button
            type="button"
            data-testid="undo"
            className="btn btn-secondary h-11 flex-1 px-4 sm:flex-none sm:px-5"
            onClick={handleUndo}
            disabled={!canUndo}
          >
            <UndoIcon size={17} />
            Undo
            <kbd className="key-hint">Z</kbd>
          </button>
          <button
            type="button"
            data-testid="restart"
            className="btn btn-secondary h-11 flex-1 px-4 sm:flex-none sm:px-5"
            onClick={requestRestart}
            disabled={won || state.moves === 0}
          >
            <RestartIcon size={17} />
            Restart
            <kbd className="key-hint">R</kbd>
          </button>
        </div>

        {/* Touch d-pad (only shown on coarse pointers via CSS) ------------ */}
        <div className="mt-3">
          <div className="dpad" role="group" aria-label="Direction pad">
            <button type="button" className="dpad-btn dpad-up" aria-label="Move up" onClick={() => handleMove('up')}>
              <ArrowUpIcon size={19} />
            </button>
            <button type="button" className="dpad-btn dpad-left" aria-label="Move left" onClick={() => handleMove('left')}>
              <ArrowLeftIcon size={19} />
            </button>
            <button type="button" className="dpad-btn dpad-down" aria-label="Move down" onClick={() => handleMove('down')}>
              <ArrowDownIcon size={19} />
            </button>
            <button type="button" className="dpad-btn dpad-right" aria-label="Move right" onClick={() => handleMove('right')}>
              <ArrowRightIcon size={19} />
            </button>
          </div>
        </div>

        <p className="mt-4 hidden text-center font-mono text-[10.5px] uppercase tracking-[0.14em] text-dim sm:block">
          Arrows / WASD to move &middot; tap a neighbouring tile &middot; {keyHintLabel('Z')} undo &middot;{' '}
          {keyHintLabel('R')} restart
        </p>
      </div>

      {confirmRestart && (
        <Dialog title="Restart run?" onClose={() => setConfirmRestart(false)}>
          <p className="text-sm leading-relaxed text-ash">
            Your moves, checkpoints and timer go back to zero. Today&rsquo;s official score is not locked
            yet, so your next finish counts.
          </p>
          <div className="mt-5 flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end">
            <button type="button" className="btn btn-secondary" onClick={() => setConfirmRestart(false)}>
              Keep playing
            </button>
            <button type="button" data-testid="confirm-restart" className="btn btn-danger" onClick={confirmRestartNow}>
              <RestartIcon size={17} />
              Restart run
            </button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
