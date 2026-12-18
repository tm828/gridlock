/**
 * Shared domain types and board-coordinate helpers for GRIDLOCK.
 *
 * A puzzle is a 9x9 grid of cells. Cells at (even, even) are "rooms" (always
 * walkable). Cells at (odd, odd) are structural walls. Cells with mixed parity
 * are passages that connect the two rooms on either side of them.
 *
 * A cell is addressed by a single index: row * 9 + col.
 */

export const GRID_SIZE = 9;
export const ROOM_GRID = 5;
export const CHECKPOINT_COUNT = 3;
export const ROOM_POSITIONS: readonly number[] = [0, 2, 4, 6, 8];
export const TOTAL_CELLS = GRID_SIZE * GRID_SIZE;

export type Cell = number;
/** `true` means the cell is a wall. */
export type WallGrid = boolean[];

export type GeneratorKind = 'dfs' | 'fallback';

export interface Puzzle {
  /** Game version identifier that participates in the seed. */
  version: string;
  generatorVersion: number;
  /** UTC calendar day, e.g. "2026-12-17". */
  dateKey: string;
  /** Public challenge number, e.g. "20261217". */
  challengeNumber: string;
  /** 32-bit uint seed derived from game version + date. */
  seed: number;
  walls: WallGrid;
  start: Cell;
  exit: Cell;
  /** Checkpoints in required collection order. */
  checkpoints: [Cell, Cell, Cell];
  /** Optimal number of moves (BFS over maze + checkpoint state). */
  par: number;
  /** Number of open passages between rooms (spanning tree + loops). */
  passages: number;
  /** Number of additional passages beyond the spanning tree. */
  loops: number;
  generator: GeneratorKind;
  /** How many candidates were generated before this one passed validation. */
  attempts: number;
}

export const rowOf = (cell: Cell): number => Math.floor(cell / GRID_SIZE);
export const colOf = (cell: Cell): number => cell % GRID_SIZE;
export const cellAt = (row: number, col: number): Cell => row * GRID_SIZE + col;

export const inBounds = (row: number, col: number): boolean =>
  row >= 0 && row < GRID_SIZE && col >= 0 && col < GRID_SIZE;

/** Rooms sit at (even, even) coordinates. */
export const isRoomCell = (cell: Cell): boolean => {
  const r = rowOf(cell);
  const c = colOf(cell);
  return r % 2 === 0 && c % 2 === 0;
};

/** Structural wall cells sit at (odd, odd) coordinates. */
export const isFixedWallCell = (cell: Cell): boolean => {
  const r = rowOf(cell);
  const c = colOf(cell);
  return r % 2 === 1 && c % 2 === 1;
};

/** 0..24 index of the room at (even, even) cell. */
export const roomIdAt = (cell: Cell): number =>
  (rowOf(cell) / 2) * ROOM_GRID + colOf(cell) / 2;

/** Cell index of a room id (0..24). */
export const cellOfRoom = (room: number): Cell =>
  cellAt(Math.floor(room / ROOM_GRID) * 2, (room % ROOM_GRID) * 2);

export const sameCell = (a: Cell, b: Cell): boolean => a === b;
