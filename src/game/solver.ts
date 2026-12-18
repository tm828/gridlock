/**
 * Shortest-path calculation.
 *
 * The puzzle is solved with a breadth-first search over the product of
 * (cell, checkpoint progress). Progress only ever increases, so the state
 * space is at most 81 cells x 4 progress levels = 324 states — exact and fast.
 */

import {
  CHECKPOINT_COUNT,
  GRID_SIZE,
  TOTAL_CELLS,
  colOf,
  rowOf,
  type Cell,
  type WallGrid,
} from './types';

export interface SolverInput {
  walls: WallGrid;
  start: Cell;
  exit: Cell;
  checkpoints: readonly Cell[];
}

export interface Solution {
  moves: number;
  /** Cells visited from start to exit, inclusive. */
  path: Cell[];
  /** Move count at which each checkpoint was collected (1-based order). */
  checkpointMoves: number[];
}

/** Orthogonal neighbour indices, or -1 when off the board. */
export function neighbourInDirection(cell: Cell, dr: number, dc: number): Cell {
  const r = rowOf(cell) + dr;
  const c = colOf(cell) + dc;
  if (r < 0 || r >= GRID_SIZE || c < 0 || c >= GRID_SIZE) return -1;
  return r * GRID_SIZE + c;
}

/** Open (non-wall) orthogonal neighbours of a cell. */
export function openNeighbours(walls: WallGrid, cell: Cell): Cell[] {
  const out: Cell[] = [];
  const n = neighbourInDirection(cell, -1, 0);
  if (n >= 0 && !walls[n]) out.push(n);
  const s = neighbourInDirection(cell, 1, 0);
  if (s >= 0 && !walls[s]) out.push(s);
  const w = neighbourInDirection(cell, 0, -1);
  if (w >= 0 && !walls[w]) out.push(w);
  const e = neighbourInDirection(cell, 0, 1);
  if (e >= 0 && !walls[e]) out.push(e);
  return out;
}

/** Precomputed adjacency list for every cell (walls get an empty list). */
export function buildAdjacency(walls: WallGrid): Cell[][] {
  const adj: Cell[][] = new Array(TOTAL_CELLS);
  for (let cell = 0; cell < TOTAL_CELLS; cell++) {
    adj[cell] = walls[cell] ? [] : openNeighbours(walls, cell);
  }
  return adj;
}

export interface OrderInsensitiveDistance {
  /** Shortest start→exit distance when checkpoint order is ignored. */
  distance: number;
  /** Shortest walk that visits all checkpoints in order (the real optimum). */
  orderedDistance: number;
}

/**
 * BFS over (cell, progress) states. Returns the optimal move count, or
 * Infinity when the exit cannot be reached with all checkpoints collected.
 */
export function shortestPathLength(input: SolverInput): number {
  const solution = solveOptimal(input, false);
  return solution ? solution.moves : Infinity;
}

/**
 * Full BFS that also reconstructs an optimal path.
 * @param stopAtExit when true, reaching the exit ends the search even if not
 *   all checkpoints were collected (used only for diagnostics / validation).
 */
export function solveOptimal(input: SolverInput, stopAtExit = false): Solution | null {
  const { walls, start, exit, checkpoints } = input;
  if (walls[start] || walls[exit]) return null;
  for (const cp of checkpoints) if (walls[cp]) return null;
  if (checkpoints.length !== CHECKPOINT_COUNT) return null;

  const adj = buildAdjacency(walls);
  const levels = CHECKPOINT_COUNT + 1;
  const totalStates = TOTAL_CELLS * levels;
  const parent = new Int32Array(totalStates).fill(-2);
  const stateIndex = (cell: Cell, progress: number): number => progress * TOTAL_CELLS + cell;

  const startState = stateIndex(start, 0);
  parent[startState] = -1;
  const queue: number[] = [startState];
  let head = 0;
  let goalState = -1;

  while (head < queue.length) {
    const state = queue[head++]!;
    const progress = Math.floor(state / TOTAL_CELLS);
    const cell = state % TOTAL_CELLS;

    if (cell === exit && (progress === CHECKPOINT_COUNT || stopAtExit)) {
      goalState = state;
      break;
    }

    for (const next of adj[cell]!) {
      let nextProgress = progress;
      if (progress < CHECKPOINT_COUNT && next === checkpoints[progress]) {
        nextProgress = progress + 1;
      }
      const nextState = stateIndex(next, nextProgress);
      if (parent[nextState] === -2) {
        parent[nextState] = state;
        queue.push(nextState);
      }
    }
  }

  if (goalState === -1) return null;

  const path: Cell[] = [];
  for (let s = goalState; s !== -1; s = parent[s]!) {
    path.push(s % TOTAL_CELLS);
  }
  path.reverse();

  // Record the move number at which each checkpoint is collected.
  const checkpointMoves: number[] = [];
  let progress = 0;
  for (let i = 1; i < path.length; i++) {
    const cell = path[i]!;
    if (progress < CHECKPOINT_COUNT && cell === checkpoints[progress]) {
      progress += 1;
      checkpointMoves.push(i);
    }
  }

  return { moves: path.length - 1, path, checkpointMoves };
}

/**
 * Diagnostic: compare the order-constrained optimum with an order-ignoring
 * walk. Useful in tests/validation to confirm the checkpoint sequence is real.
 */
export function compareOrderedVsUnordered(input: SolverInput): OrderInsensitiveDistance {
  const ordered = solveOptimal(input, false);
  let unordered = Infinity;
  if (ordered) {
    // Unordered walk = shortest route that touches start, all checkpoints and
    // exit in any order. With only 3 checkpoints we can just run BFS over
    // (cell, visitedMask) states.
    const { walls, start, exit, checkpoints } = input;
    const adj = buildAdjacency(walls);
    const cpBit = new Map<Cell, number>();
    checkpoints.forEach((cp, i) => cpBit.set(cp, 1 << i));
    const allMask = (1 << checkpoints.length) - 1;
    const dist = new Int16Array(TOTAL_CELLS * (allMask + 1)).fill(-1);
    const idx = (cell: Cell, mask: number): number => mask * TOTAL_CELLS + cell;
    let startMask = cpBit.get(start) ?? 0;
    dist[idx(start, startMask)] = 0;
    const q: number[] = [idx(start, startMask)];
    let h = 0;
    while (h < q.length) {
      const state = q[h++]!;
      const mask = Math.floor(state / TOTAL_CELLS);
      const cell = state % TOTAL_CELLS;
      const d = dist[state]!;
      if (cell === exit && mask === allMask) {
        unordered = d;
        break;
      }
      for (const next of adj[cell]!) {
        const nm = mask | (cpBit.get(next) ?? 0);
        const ns = idx(next, nm);
        if (dist[ns] === -1) {
          dist[ns] = d + 1;
          q.push(ns);
        }
      }
    }
  }
  return { distance: unordered, orderedDistance: ordered ? ordered.moves : Infinity };
}
