/**
 * Game mechanics — pure, framework-free state transitions.
 *
 * Rules implemented here:
 *  - A move is only accepted into an orthogonally adjacent, non-wall cell.
 *  - Every accepted move increments `moves`, even if it is later undone.
 *  - Checkpoints are collected in order (1 → 2 → 3) and stay collected.
 *  - The exit only finishes the maze once all three checkpoints are collected.
 *  - The timer starts on the first accepted move and stops on completion.
 *  - Undo steps back along the path; it never refunds moves or checkpoints.
 *  - Backtracking is ordinary movement and costs moves like anything else.
 */

import { neighbourInDirection, openNeighbours } from './solver';
import {
  CHECKPOINT_COUNT,
  GRID_SIZE,
  cellAt,
  colOf,
  rowOf,
  type Cell,
  type Puzzle,
} from './types';

export type Direction = 'up' | 'down' | 'left' | 'right';
export type GameStatus = 'playing' | 'won';

export const DIRECTION_DELTAS: Record<Direction, { dr: number; dc: number }> = {
  up: { dr: -1, dc: 0 },
  down: { dr: 1, dc: 0 },
  left: { dr: 0, dc: -1 },
  right: { dr: 0, dc: 1 },
};

export type GameEvent =
  | { type: 'start' }
  | { type: 'moved'; cell: Cell; direction: Direction }
  | { type: 'checkpoint'; cell: Cell; direction: Direction; checkpointIndex: number }
  | { type: 'won'; cell: Cell; direction: Direction }
  | { type: 'blocked'; direction: Direction; cell?: Cell }
  | { type: 'exit-locked'; cell: Cell; direction: Direction }
  | { type: 'undo'; cell: Cell }
  | { type: 'undo-none' }
  | { type: 'restart' }
  | { type: 'ignored' };

export interface GameState {
  /** Visited cells from start to the current position (inclusive). */
  path: Cell[];
  /** Accepted forward moves. Never decreases, even on undo. */
  moves: number;
  /** Number of checkpoints collected in order (0..3). Permanent. */
  collected: number;
  status: GameStatus;
  /** Time banked as of the last state-changing action. */
  elapsedMs: number;
  /** Timestamp the timer started running, or null when paused / not started. */
  runSince: number | null;
  /** Most recent event, for UI feedback. */
  event: GameEvent;
  /** Monotonic event counter, handy as an animation key. */
  nonce: number;
}

export function createGame(puzzle: Puzzle): GameState {
  return {
    path: [puzzle.start],
    moves: 0,
    collected: 0,
    status: 'playing',
    elapsedMs: 0,
    runSince: null,
    event: { type: 'start' },
    nonce: 0,
  };
}

export function currentCell(state: GameState): Cell {
  return state.path[state.path.length - 1];
}

/** Elapsed time including the currently running segment. */
export function liveElapsed(state: GameState, now: number): number {
  return state.elapsedMs + (state.runSince !== null ? Math.max(0, now - state.runSince) : 0);
}

/** Pause the timer: move the running segment into the bank. */
export function bankTime(state: GameState, now: number): GameState {
  if (state.runSince === null) return state;
  return {
    ...state,
    elapsedMs: state.elapsedMs + Math.max(0, now - state.runSince),
    runSince: null,
  };
}

/** Resume the timer after a bank if the run has started and is still playing. */
export function resumeTimer(state: GameState, now: number): GameState {
  if (state.runSince !== null || state.status !== 'playing' || state.moves === 0) return state;
  return { ...state, runSince: now };
}

/** True when the exit will finish the maze if stepped on. */
export function isExitOpen(state: GameState): boolean {
  return state.collected >= CHECKPOINT_COUNT;
}

/** Index of the next checkpoint to collect (0-based), or null when all are done. */
export function nextCheckpointIndex(state: GameState): number | null {
  return state.collected < CHECKPOINT_COUNT ? state.collected : null;
}

function withEvent(state: GameState, event: GameEvent): GameState {
  return { ...state, event, nonce: state.nonce + 1 };
}

/** Try to move one cell in a direction. */
export function move(state: GameState, puzzle: Puzzle, direction: Direction, now: number): GameState {
  if (state.status !== 'playing') return withEvent(state, { type: 'ignored' });

  const delta = DIRECTION_DELTAS[direction];
  const target = neighbourInDirection(currentCell(state), delta.dr, delta.dc);
  // Off-board moves are silently ignored (no move is consumed).
  if (target < 0) return withEvent(state, { type: 'blocked', direction });
  if (puzzle.walls[target]) return withEvent(state, { type: 'blocked', direction, cell: target });

  const runSince = state.runSince ?? now;
  const collecting =
    state.collected < CHECKPOINT_COUNT && target === puzzle.checkpoints[state.collected];
  const collected = collecting ? state.collected + 1 : state.collected;
  const path = [...state.path, target];
  const base: GameState = {
    ...state,
    path,
    moves: state.moves + 1,
    collected,
    runSince,
    status: 'playing',
  };

  if (target === puzzle.exit) {
    if (collected === CHECKPOINT_COUNT) {
      // Finish: bank the final time segment and stop the clock.
      return withEvent(
        {
          ...base,
          status: 'won',
          elapsedMs: state.elapsedMs + Math.max(0, now - runSince),
          runSince: null,
        },
        { type: 'won', cell: target, direction },
      );
    }
    return withEvent(base, { type: 'exit-locked', cell: target, direction });
  }

  if (collecting) {
    return withEvent(base, {
      type: 'checkpoint',
      cell: target,
      direction,
      checkpointIndex: collected - 1,
    });
  }
  return withEvent(base, { type: 'moved', cell: target, direction });
}

/** Step back one cell. Moves and collected checkpoints are NOT refunded. */
export function undo(state: GameState, _puzzle: Puzzle): GameState {
  if (state.status !== 'playing') return withEvent(state, { type: 'ignored' });
  if (state.path.length <= 1) return withEvent(state, { type: 'undo-none' });
  const path = state.path.slice(0, -1);
  return withEvent({ ...state, path }, { type: 'undo', cell: path[path.length - 1] });
}

/** Reset position, moves, checkpoints and timer. */
export function restart(state: GameState, puzzle: Puzzle): GameState {
  return { ...createGame(puzzle), nonce: state.nonce + 1, event: { type: 'restart' } };
}

/** Attempt to move onto a specific cell (used for taps). Returns unchanged state if not adjacent. */
export function moveToCell(state: GameState, puzzle: Puzzle, cell: Cell, now: number): GameState {
  const current = currentCell(state);
  const dr = rowOf(cell) - rowOf(current);
  const dc = colOf(cell) - colOf(current);
  if (Math.abs(dr) + Math.abs(dc) !== 1) {
    return withEvent(state, { type: 'ignored' });
  }
  const direction: Direction = dr === -1 ? 'up' : dr === 1 ? 'down' : dc === -1 ? 'left' : 'right';
  return move(state, puzzle, direction, now);
}

/** Open, orthogonally adjacent cells the player could legally step into right now. */
export function legalTargets(state: GameState, puzzle: Puzzle): Set<Cell> {
  if (state.status !== 'playing') return new Set();
  return new Set(openNeighbours(puzzle.walls, currentCell(state)));
}

/* ------------------------------------------------------------------ */
/* Persistence snapshots                                               */
/* ------------------------------------------------------------------ */

export interface GameSnapshot {
  path: Cell[];
  moves: number;
  collected: number;
  elapsedMs: number;
  /** True once the first move has been made (timer has started at least once). */
  started: boolean;
  status: GameStatus;
}

export function snapshotGame(state: GameState): GameSnapshot {
  return {
    path: [...state.path],
    moves: state.moves,
    collected: state.collected,
    elapsedMs: state.elapsedMs,
    started: state.moves > 0,
    status: state.status,
  };
}

/**
 * Restore a snapshot against a puzzle, validating every cell. Corrupt or
 * mismatched snapshots fall back to a fresh game. The timer resumes running
 * immediately if the run had already started.
 */
export function restoreGame(puzzle: Puzzle, snapshot: GameSnapshot, now: number): GameState {
  const fresh = createGame(puzzle);
  if (!snapshot || !Array.isArray(snapshot.path) || snapshot.path.length === 0) return fresh;

  const path = snapshot.path;
  if (path[0] !== puzzle.start) return fresh;
  for (let i = 0; i < path.length; i++) {
    const cell = path[i];
    if (!Number.isInteger(cell) || cell < 0 || cell >= GRID_SIZE * GRID_SIZE) return fresh;
    if (puzzle.walls[cell]) return fresh;
    if (i > 0) {
      const prev = path[i - 1];
      const d = Math.abs(rowOf(prev) - rowOf(cell)) + Math.abs(colOf(prev) - colOf(cell));
      if (d !== 1 || !openNeighbours(puzzle.walls, prev).includes(cell)) return fresh;
    }
  }

  const moves = Number.isFinite(snapshot.moves) ? Math.max(0, Math.floor(snapshot.moves)) : 0;
  if (moves < path.length - 1) return fresh;
  const collected = Math.min(
    CHECKPOINT_COUNT,
    Math.max(0, Math.min(moves, Math.floor(Number(snapshot.collected) || 0))),
  );
  const elapsedMs = Number.isFinite(snapshot.elapsedMs) ? Math.max(0, snapshot.elapsedMs) : 0;
  const started = moves > 0;

  return {
    path: [...path],
    moves,
    collected,
    status: 'playing',
    elapsedMs,
    runSince: started ? now : null,
    event: { type: 'start' },
    nonce: 0,
  };
}

/** Parse a "r,c" or cell-index free helper for tests: returns the cell at row/col. */
export const cellFromRowCol = (row: number, col: number): Cell => cellAt(row, col);
