import { describe, expect, it } from 'vitest';
import {
  bankTime,
  createGame,
  currentCell,
  isExitOpen,
  legalTargets,
  liveElapsed,
  move,
  moveToCell,
  nextCheckpointIndex,
  restart,
  restoreGame,
  resumeTimer,
  snapshotGame,
  undo,
  type Direction,
  type GameState,
} from './engine';
import { roomEdgeKey, wallsFromOpenEdges } from './maze';
import { generatePuzzleForDateKey } from './puzzle';
import { solveOptimal } from './solver';
import { colOf, rowOf, type Cell } from './types';

const puzzle = generatePuzzleForDateKey('2026-12-17'); // PAR 34, start 26, exit 40, CPs [2, 54, 56]

/** Walls for a straight corridor of rooms 0-1-2-3-4 along the top row. */
function lineWalls(): boolean[] {
  const open = new Set<number>();
  for (const [a, b] of [
    [0, 1],
    [1, 2],
    [2, 3],
    [3, 4],
  ] as const) {
    open.add(roomEdgeKey(a, b));
  }
  return wallsFromOpenEdges(open);
}
const solution = solveOptimal({
  walls: puzzle.walls,
  start: puzzle.start,
  exit: puzzle.exit,
  checkpoints: puzzle.checkpoints,
})!;

function directionBetween(from: Cell, to: Cell): Direction {
  const dr = rowOf(to) - rowOf(from);
  const dc = colOf(to) - colOf(from);
  if (dr === -1) return 'up';
  if (dr === 1) return 'down';
  if (dc === -1) return 'left';
  return 'right';
}

/** Play along the optimal path using directional moves. `now` advances 1s per move. */
function playSolution(startNow = 1_000_000, stepMs = 1000): GameState {
  let state = createGame(puzzle);
  let now = startNow;
  for (let i = 1; i < solution.path.length; i++) {
    state = move(state, puzzle, directionBetween(solution.path[i - 1], solution.path[i]), now);
    now += stepMs;
  }
  return state;
}

describe('game start state', () => {
  it('starts on START with zero moves, no checkpoints and a stopped timer', () => {
    const state = createGame(puzzle);
    expect(currentCell(state)).toBe(puzzle.start);
    expect(state.path).toEqual([puzzle.start]);
    expect(state.moves).toBe(0);
    expect(state.collected).toBe(0);
    expect(state.status).toBe('playing');
    expect(liveElapsed(state, 9_999_999)).toBe(0);
    expect(state.runSince).toBeNull();
  });
});

describe('movement rules', () => {
  it('accepts connected passages and counts each accepted move', () => {
    let state = createGame(puzzle);
    let now = 1000;
    for (let i = 1; i <= 5; i++) {
      state = move(state, puzzle, directionBetween(solution.path[i - 1], solution.path[i]), now);
      expect(state.moves).toBe(i);
      expect(state.path).toHaveLength(i + 1);
      expect(currentCell(state)).toBe(solution.path[i]);
      now += 500;
    }
  });

  it('never allows moving through walls or off the board', () => {
    // Probe every direction from START: moves into walls / off-board must be
    // rejected without touching moves, path, checkpoints or the timer.
    const state = createGame(puzzle);
    const deltas: Record<Direction, [number, number]> = {
      up: [-1, 0],
      down: [1, 0],
      left: [0, -1],
      right: [0, 1],
    };
    let blockedCount = 0;
    for (const dir of ['up', 'down', 'left', 'right'] as const) {
      const [dr, dc] = deltas[dir];
      const r = rowOf(puzzle.start) + dr;
      const c = colOf(puzzle.start) + dc;
      const offBoard = r < 0 || r > 8 || c < 0 || c > 8;
      const target = r * 9 + c;
      const hitWall = !offBoard && puzzle.walls[target];
      const next = move(state, puzzle, dir, 5000);
      if (offBoard || hitWall) {
        blockedCount++;
        expect(next.moves).toBe(0);
        expect(next.path).toEqual([puzzle.start]);
        expect(next.collected).toBe(0);
        expect(next.runSince).toBeNull();
        expect(next.event.type).toBe('blocked');
        expect(liveElapsed(next, 60_000)).toBe(0); // a rejected move does not start the timer
      } else {
        expect(next.moves).toBe(1);
        expect(currentCell(next)).toBe(target);
      }
    }
    expect(blockedCount).toBeGreaterThan(0);

    // Also probe walls from the middle of the maze: at least one wall is hit
    // somewhere along the optimal path, and it never changes the position.
    let mid = createGame(puzzle);
    let now = 1000;
    let wallHits = 0;
    for (let i = 1; i < 12; i++) {
      mid = move(mid, puzzle, directionBetween(solution.path[i - 1], solution.path[i]), now);
      now += 100;
      for (const dir of ['up', 'down', 'left', 'right'] as const) {
        const [dr, dc] = deltas[dir];
        const r = rowOf(currentCell(mid)) + dr;
        const c = colOf(currentCell(mid)) + dc;
        if (r < 0 || r > 8 || c < 0 || c > 8 || puzzle.walls[r * 9 + c]) {
          const before = mid;
          mid = move(mid, puzzle, dir, now);
          expect(mid.path).toEqual(before.path);
          expect(mid.moves).toBe(before.moves);
          expect(mid.event.type).toBe('blocked');
          wallHits++;
        }
      }
    }
    expect(wallHits).toBeGreaterThan(0);
  });

  it('ignores diagonal and non-adjacent taps', () => {
    const state = createGame(puzzle);
    const diagonal = puzzle.start + 10;
    const same = moveToCell(state, puzzle, diagonal, 1000);
    expect(same.moves).toBe(0);
    expect(same.event.type).toBe('ignored');
    const far = moveToCell(state, puzzle, puzzle.exit, 1000);
    expect(far.moves).toBe(0);
    // An adjacent open cell is accepted.
    const legal = [...legalTargets(state, puzzle)];
    expect(legal.length).toBeGreaterThan(0);
    const ok = moveToCell(state, puzzle, legal[0], 1000);
    expect(ok.moves).toBe(1);
    expect(ok.event.type).toBe('moved');
  });

  it('offers exactly the open neighbours as legal targets', () => {
    let state = createGame(puzzle);
    const targets = legalTargets(state, puzzle);
    const cell = currentCell(state);
    const geometric = [cell - 9, cell - 1, cell + 1, cell + 9].filter((c) => {
      if (c < 0 || c > 80) return false;
      return Math.abs(rowOf(c) - rowOf(cell)) + Math.abs(colOf(c) - colOf(cell)) === 1;
    });
    expect([...targets].sort()).toEqual(geometric.filter((c) => !puzzle.walls[c]).sort());
    state = move(state, puzzle, directionBetween(cell, solution.path[1]), 1000);
    expect(legalTargets(state, puzzle).size).toBeGreaterThan(0);
  });
});

describe('checkpoints and exit', () => {
  it('walks the optimal solution and finishes in PAR moves with all checkpoints', () => {
    const state = playSolution();
    expect(state.status).toBe('won');
    expect(state.moves).toBe(puzzle.par);
    expect(state.moves).toBe(34);
    expect(state.collected).toBe(3);
    expect(currentCell(state)).toBe(puzzle.exit);
    expect(isExitOpen(state)).toBe(true);
    expect(nextCheckpointIndex(state)).toBeNull();
    expect(state.event.type).toBe('won');
  });

  it('collects checkpoints in order and announces each one', () => {
    let state = createGame(puzzle);
    const checkpointEvents: number[] = [];
    for (let i = 1; i < solution.path.length; i++) {
      state = move(state, puzzle, directionBetween(solution.path[i - 1], solution.path[i]), 1000 + i * 100);
      if (state.event.type === 'checkpoint') checkpointEvents.push(state.event.checkpointIndex);
    }
    expect(checkpointEvents).toEqual([0, 1, 2]);
    expect(solution.checkpointMoves).toEqual([8, 16, 22]);
  });

  it('does not collect checkpoint 2 before checkpoint 1, and refuses to finish at a locked exit', () => {
    // Custom legal board: line of rooms 0-1-2-3-4 (cells 0,2,4,6,8).
    // CP1 = room 3, CP2 = room 1, CP3 = room 4. Starting at room 0 the player
    // reaches room 1 (CP2's cell) first: nothing may be collected.
    const custom = {
      ...puzzle,
      walls: lineWalls(),
      start: 0,
      exit: 4,
      checkpoints: [6, 2, 8] as [Cell, Cell, Cell],
      par: 8,
    };
    let state = createGame(custom);
    state = moveToCell(state, custom, 1, 2000); // corridor
    state = moveToCell(state, custom, 2, 2100); // room 1 = CP2's cell, but CP1 has not been collected
    expect(state.collected).toBe(0);
    expect(state.event.type).toBe('moved');
    expect(state.moves).toBe(2);

    // Walk to the exit with missing checkpoints: the move is accepted but does not finish.
    const locked = { ...custom, exit: 2 };
    let s2 = createGame(locked);
    s2 = moveToCell(s2, locked, 1, 2000);
    s2 = moveToCell(s2, locked, 2, 2100);
    expect(s2.status).toBe('playing');
    expect(s2.moves).toBe(2);
    expect(s2.event.type).toBe('exit-locked');
    expect(s2.collected).toBe(0);
    expect(liveElapsed(s2, 99_999)).toBe(97_999); // timer started at the first move (t=2000)
    // Stepping off the locked exit is an ordinary move.
    const off = moveToCell(s2, locked, 1, 3000);
    expect(off.status).toBe('playing');
    expect(off.moves).toBe(3);
  });

  it('stepping on a later checkpoint out of order collects nothing', () => {
    // Line of rooms 0-1-2-3-4 (cells 0,2,4,6,8): CP1 = room 3, CP2 = room 1,
    // CP3 = room 4, and the exit is room 4 too, so CP3 is collected on arrival.
    const custom = {
      ...puzzle,
      walls: lineWalls(),
      start: 0,
      exit: 8,
      checkpoints: [6, 2, 8] as [Cell, Cell, Cell],
      par: 16,
    };
    // Walk 0 -> room1 (cell 2, CP2 cell) before CP1: nothing collected yet.
    let state = createGame(custom);
    state = moveToCell(state, custom, 1, 1000);
    state = moveToCell(state, custom, 2, 1100);
    expect(state.collected).toBe(0);
    // Continue to room3 (cell 6 = CP1): collected becomes 1.
    for (const cell of [3, 4, 5, 6]) state = moveToCell(state, custom, cell, 1200 + cell);
    expect(state.collected).toBe(1);
    // Backtrack to room1 (cell 2 = CP2): collected becomes 2.
    for (const cell of [5, 4, 3, 2]) state = moveToCell(state, custom, cell, 1300 + cell);
    expect(state.collected).toBe(2);
    // Forward to room4 (cell 8 = CP3 + EXIT): collected becomes 3 and the game ends.
    for (const cell of [3, 4, 5, 6, 7, 8]) state = moveToCell(state, custom, cell, 1400 + cell);
    expect(state.collected).toBe(3);
    expect(state.status).toBe('won');
    expect(state.moves).toBe(16);
  });
});

describe('timer', () => {
  it('starts on the first accepted move and not before', () => {
    let state = createGame(puzzle);
    expect(liveElapsed(state, 50_000)).toBe(0);
    const firstDir = directionBetween(puzzle.start, solution.path[1]);
    state = move(state, puzzle, firstDir, 10_000);
    expect(state.runSince).toBe(10_000);
    expect(liveElapsed(state, 10_000)).toBe(0);
    expect(liveElapsed(state, 14_500)).toBe(4500);
  });

  it('stops on completion and includes the final thinking segment', () => {
    let state = createGame(puzzle);
    let now = 10_000;
    for (let i = 1; i < solution.path.length; i++) {
      now += 1500; // 1.5s per move; the final move lands at now
      state = move(state, puzzle, directionBetween(solution.path[i - 1], solution.path[i]), now);
    }
    expect(state.status).toBe('won');
    expect(state.runSince).toBeNull();
    // The clock starts on the first move, so 33 intervals of 1.5s are counted.
    expect(state.elapsedMs).toBe(33 * 1500);
    // Time does not continue after the finish.
    expect(liveElapsed(state, now + 1_000_000)).toBe(49_500);
    // Further input is ignored.
    const after = move(state, puzzle, 'left', now + 5_000);
    expect(after.moves).toBe(34);
    expect(after.elapsedMs).toBe(49_500);
  });

  it('banks and resumes time across a pause', () => {
    let state = createGame(puzzle);
    state = move(state, puzzle, directionBetween(puzzle.start, solution.path[1]), 1000);
    let banked = bankTime(state, 5000);
    expect(banked.elapsedMs).toBe(4000);
    expect(banked.runSince).toBeNull();
    expect(liveElapsed(banked, 100_000)).toBe(4000);
    // Nothing running before the first move: banking is a no-op.
    expect(bankTime(createGame(puzzle), 5000).elapsedMs).toBe(0);
    // Paused before the first move stays paused.
    expect(resumeTimer(createGame(puzzle), 6000).runSince).toBeNull();
    // After starting, the timer resumes from the banked value.
    const resumed = resumeTimer(banked, 8000);
    expect(resumed.runSince).toBe(8000);
    expect(liveElapsed(resumed, 9500)).toBe(5500);
  });
});

describe('undo and restart', () => {
  it('undo steps back one cell without refunding the move', () => {
    let state = createGame(puzzle);
    let now = 1000;
    for (let i = 1; i <= 4; i++) {
      state = move(state, puzzle, directionBetween(solution.path[i - 1], solution.path[i]), now);
      now += 250;
    }
    const beforeUndo = state;
    state = undo(state, puzzle);
    expect(state.path).toEqual(solution.path.slice(0, 4));
    expect(currentCell(state)).toBe(solution.path[3]);
    expect(state.moves).toBe(beforeUndo.moves); // NOT refunded
    expect(state.event.type).toBe('undo');
    // Moves happened at 1000, 1250, 1500, 1750 so the timer started at 1000.
    // It keeps running through an undo: at now + 1000 the elapsed time is 3000 - 1000.
    expect(now).toBe(2000);
    expect(liveElapsed(state, now + 1000)).toBe(2000);
    expect(liveElapsed(state, now + 2000)).toBe(3000);
    // The next forward move still increments the move total.
    const forward = move(state, puzzle, directionBetween(solution.path[3], solution.path[4]), now + 1000);
    expect(forward.moves).toBe(5); // 4 moves made + 1 after the undo (the undone move is not refunded)
    expect(forward.path.at(-1)).toBe(solution.path[4]);
  });

  it('does nothing at START', () => {
    const state = createGame(puzzle);
    const after = undo(state, puzzle);
    expect(after.path).toEqual([puzzle.start]);
    expect(after.event.type).toBe('undo-none');
    expect(after.moves).toBe(0);
  });

  it('keeps collected checkpoints after undoing off a checkpoint', () => {
    let state = createGame(puzzle);
    let now = 1000;
    const cpMove = solution.checkpointMoves[0];
    for (let i = 1; i <= cpMove; i++) {
      state = move(state, puzzle, directionBetween(solution.path[i - 1], solution.path[i]), now);
      now += 100;
    }
    expect(state.collected).toBe(1);
    state = undo(state, puzzle);
    state = undo(state, puzzle);
    expect(state.collected).toBe(1);
    expect(state.moves).toBe(cpMove);
    expect(state.path).toHaveLength(cpMove - 1);
  });

  it('allows backtracking as ordinary movement and counts it', () => {
    let state = createGame(puzzle);
    const a = solution.path[0];
    const b = solution.path[1];
    state = move(state, puzzle, directionBetween(a, b), 1000);
    state = move(state, puzzle, directionBetween(b, a), 2000);
    expect(state.moves).toBe(2);
    expect(currentCell(state)).toBe(a);
    expect(state.path).toEqual([a, b, a]);
  });

  it('is ignored once the puzzle is won', () => {
    const won = playSolution();
    expect(undo(won, puzzle).moves).toBe(34);
    expect(undo(won, puzzle).path).toHaveLength(won.path.length);
  });

  it('restart resets position, moves, checkpoints and timer', () => {
    let state = createGame(puzzle);
    state = move(state, puzzle, directionBetween(solution.path[0], solution.path[1]), 1000);
    state = bankTime(state, 4000);
    const fresh = restart(state, puzzle);
    expect(fresh.path).toEqual([puzzle.start]);
    expect(fresh.moves).toBe(0);
    expect(fresh.collected).toBe(0);
    expect(fresh.elapsedMs).toBe(0);
    expect(fresh.runSince).toBeNull();
    expect(fresh.status).toBe('playing');
    expect(fresh.event.type).toBe('restart');
    expect(fresh.nonce).toBe(state.nonce + 1);
  });

  it('a restarted run can still be completed normally', () => {
    let state = createGame(puzzle);
    state = move(state, puzzle, directionBetween(solution.path[0], solution.path[1]), 1000);
    state = restart(state, puzzle);
    let now = 5000;
    for (let i = 1; i < solution.path.length; i++) {
      state = move(state, puzzle, directionBetween(solution.path[i - 1], solution.path[i]), now);
      now += 1000;
    }
    expect(state.status).toBe('won');
    expect(state.moves).toBe(puzzle.par);
    expect(state.elapsedMs).toBe(33_000); // first move at t=5000, last at t=38000
  });
});

describe('snapshots', () => {
  it('round-trips an in-progress run and resumes the timer', () => {
    let state = createGame(puzzle);
    let now = 1000;
    for (let i = 1; i <= 10; i++) {
      state = move(state, puzzle, directionBetween(solution.path[i - 1], solution.path[i]), now);
      now += 1000;
    }
    const banked = bankTime(state, now);
    const snapshot = snapshotGame(banked);
    expect(snapshot.started).toBe(true);
    const restored = restoreGame(puzzle, snapshot, 99_000);
    expect(restored.path).toEqual(state.path);
    expect(restored.moves).toBe(10);
    expect(restored.collected).toBe(state.collected);
    expect(restored.status).toBe('playing');
    expect(restored.runSince).toBe(99_000);
    expect(liveElapsed(restored, 100_000)).toBe(banked.elapsedMs + 1000);
  });

  it('rejects snapshots that do not belong to the puzzle or cross walls', () => {
    const fresh = createGame(puzzle);
    // Wrong start.
    expect(restoreGame(puzzle, { ...snapshotGame(fresh), path: [puzzle.exit] }, 1).path).toEqual([puzzle.start]);
    // Through a wall: find a wall cell adjacent to start.
    const wallNeighbour = [puzzle.start - 9, puzzle.start - 1, puzzle.start + 1, puzzle.start + 9].find(
      (c) => c >= 0 && c < 81 && puzzle.walls[c],
    );
    if (wallNeighbour !== undefined) {
      const bad = restoreGame(
        puzzle,
        { path: [puzzle.start, wallNeighbour], moves: 1, collected: 0, elapsedMs: 0, started: true, status: 'playing' },
        1,
      );
      expect(bad.path).toEqual([puzzle.start]);
    }
    // Non-adjacent jump.
    const jump = restoreGame(
      puzzle,
      { path: [puzzle.start, puzzle.exit], moves: 1, collected: 0, elapsedMs: 0, started: true, status: 'playing' },
      1,
    );
    expect(jump.path).toEqual([puzzle.start]);
    // Corrupt move count (less than steps walked).
    const corrupt = restoreGame(
      puzzle,
      { path: [puzzle.start, solution.path[1]], moves: 0, collected: 0, elapsedMs: 0, started: false, status: 'playing' },
      1,
    );
    expect(corrupt.path).toEqual([puzzle.start]);
  });
});
