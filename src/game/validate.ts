/**
 * Puzzle validation.
 *
 * Every generated puzzle must pass ALL structural, reachability, ordering and
 * difficulty checks before it is shown to players. A failed candidate is
 * discarded and the generator tries the next deterministic candidate.
 */

import { buildAdjacency, solveOptimal } from './solver';
import {
  CHECKPOINT_COUNT,
  GRID_SIZE,
  ROOM_GRID,
  TOTAL_CELLS,
  colOf,
  isFixedWallCell,
  isRoomCell,
  rowOf,
  type Cell,
  type Puzzle,
  type WallGrid,
} from './types';

export { GRID_SIZE };

export interface DifficultyBounds {
  minPar: number;
  maxPar: number;
  minLoops: number;
  maxLoops: number;
}

export interface ValidationResult {
  valid: boolean;
  errors: string[];
  /** Optimal moves computed independently during validation (null if unsolvable). */
  optimalMoves: number | null;
}

/** Rules that hold for any candidate produced by the maze generator. */
export function validateMazeShape(walls: WallGrid): string[] {
  const errors: string[] = [];
  if (!Array.isArray(walls) || walls.length !== TOTAL_CELLS) {
    return ['wall grid must have 81 cells'];
  }
  // Rooms are always open; (odd, odd) cells are always walls.
  for (let cell = 0; cell < TOTAL_CELLS; cell++) {
    if (isRoomCell(cell) && walls[cell]) errors.push(`room cell ${cell} is a wall`);
    if (isFixedWallCell(cell) && !walls[cell]) errors.push(`structural wall ${cell} is open`);
  }
  // Every other cell is either a room (open) or a corridor cell. Corridor cells
  // only ever sit between two rooms, so an open corridor is always walkable
  // from both sides and a closed one is simply a wall block.
  return errors;
}

/**
 * Simulate walking a route cell by cell. Confirms the route only uses open,
 * orthogonally adjacent cells, collects checkpoints in order, and finishes at
 * the exit after all checkpoints are collected.
 */
export function validateRoute(puzzle: Pick<Puzzle, 'walls' | 'start' | 'exit' | 'checkpoints'>, route: readonly Cell[]): string[] {
  const errors: string[] = [];
  if (route.length === 0) return ['route is empty'];
  if (route[0] !== puzzle.start) errors.push('route does not start at START');
  let progress = 0;
  for (let i = 0; i < route.length; i++) {
    const cell = route[i];
    if (cell < 0 || cell >= TOTAL_CELLS || puzzle.walls[cell]) {
      errors.push(`route enters wall or off-board cell at step ${i}`);
      break;
    }
    if (i > 0) {
      const prev = route[i - 1];
      const distance = Math.abs(rowOf(prev) - rowOf(cell)) + Math.abs(colOf(prev) - colOf(cell));
      if (distance !== 1) errors.push(`route step ${i} is not an orthogonal move`);
    }
    if (progress < CHECKPOINT_COUNT && cell === puzzle.checkpoints[progress]) progress += 1;
  }
  if (route[route.length - 1] !== puzzle.exit) errors.push('route does not end at EXIT');
  if (progress !== CHECKPOINT_COUNT) errors.push('route does not collect all checkpoints in order');
  return errors;
}

/** All rooms must be reachable from START through open passages. */
export function validateConnectivity(walls: WallGrid, start: Cell): string[] {
  if (walls[start]) return ['start is a wall'];
  const adj = buildAdjacency(walls);
  const seen = new Set<Cell>([start]);
  const queue: Cell[] = [start];
  for (let head = 0; head < queue.length; head++) {
    for (const next of adj[queue[head]]) {
      if (!seen.has(next)) {
        seen.add(next);
        queue.push(next);
      }
    }
  }
  const errors: string[] = [];
  for (let room = 0; room < ROOM_GRID * ROOM_GRID; room++) {
    const cell = Math.floor(room / ROOM_GRID) * 2 * GRID_SIZE + (room % ROOM_GRID) * 2;
    if (!seen.has(cell)) errors.push(`room ${room} is unreachable from START`);
  }
  return errors;
}

/**
 * Full validation of a generated puzzle.
 * @param bounds difficulty window; pass null to skip difficulty checks
 *   (used for the deterministic fallback puzzle, which is validated for
 *   correctness only).
 */
export function validatePuzzle(puzzle: Puzzle, bounds: DifficultyBounds | null): ValidationResult {
  const errors: string[] = [];

  /* Structure ------------------------------------------------------------- */
  errors.push(...validateMazeShape(puzzle.walls));

  const { start, exit, checkpoints } = puzzle;
  if (checkpoints.length !== CHECKPOINT_COUNT) errors.push('puzzle must have exactly 3 checkpoints');
  if (!isRoomCell(start)) errors.push('START must be a room cell');
  if (!isRoomCell(exit)) errors.push('EXIT must be a room cell');
  for (const cell of checkpoints) {
    if (!isRoomCell(cell)) errors.push('checkpoint must be a room cell');
  }
  if (start === exit) errors.push('START and EXIT must differ');
  const special = [start, exit, ...checkpoints];
  if (new Set(special).size !== special.length) {
    errors.push('START, EXIT and checkpoints must all be distinct');
  }

  /* Connectivity ---------------------------------------------------------- */
  if (errors.length === 0) {
    errors.push(...validateConnectivity(puzzle.walls, start));
  }

  /* Solvability + optimal moves ------------------------------------------- */
  let optimalMoves: number | null = null;
  if (errors.length === 0) {
    const solution = solveOptimal({ walls: puzzle.walls, start, exit, checkpoints });
    if (!solution) {
      errors.push('puzzle has no valid solution');
    } else {
      optimalMoves = solution.moves;
      if (solution.moves !== puzzle.par) {
        errors.push(`stored PAR ${puzzle.par} does not match computed optimum ${solution.moves}`);
      }
    }
  }

  /* Difficulty ------------------------------------------------------------ */
  if (bounds) {
    if (optimalMoves !== null) {
      if (optimalMoves < bounds.minPar) errors.push(`too easy: optimum ${optimalMoves} < ${bounds.minPar}`);
      if (optimalMoves > bounds.maxPar) errors.push(`too hard: optimum ${optimalMoves} > ${bounds.maxPar}`);
    }
    if (puzzle.loops < bounds.minLoops) errors.push(`too few alternative passages: ${puzzle.loops}`);
    if (puzzle.loops > bounds.maxLoops) errors.push(`too many alternative passages: ${puzzle.loops}`);
  }

  return { valid: errors.length === 0, errors, optimalMoves };
}
