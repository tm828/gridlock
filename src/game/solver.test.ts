import { describe, expect, it } from 'vitest';
import { buildFallbackMaze, roomEdgeKey, wallsFromOpenEdges } from './maze';
import {
  buildAdjacency,
  compareOrderedVsUnordered,
  neighbourInDirection,
  openNeighbours,
  shortestPathLength,
  solveOptimal,
} from './solver';
import { cellOfRoom } from './types';
import type { Cell } from './types';

/** Build a wall grid from room-edge pairs like ["0-1", "1-2"]. */
function lineMaze(edges: string[]): boolean[] {
  const open = new Set<number>();
  for (const e of edges) {
    const [a, b] = e.split('-').map(Number);
    open.add(roomEdgeKey(a, b));
  }
  return wallsFromOpenEdges(open);
}

const cells = (...rooms: number[]): Cell[] => rooms.map(cellOfRoom);

describe('neighbours and adjacency', () => {
  it('never wraps around board edges', () => {
    expect(neighbourInDirection(0, 0, -1)).toBe(-1);
    expect(neighbourInDirection(0, -1, 0)).toBe(-1);
    expect(neighbourInDirection(8, 0, 1)).toBe(-1);
    expect(neighbourInDirection(80, 0, 1)).toBe(-1);
    expect(neighbourInDirection(40, -1, 0)).toBe(31);
    expect(neighbourInDirection(40, 1, 0)).toBe(49);
    expect(neighbourInDirection(40, 0, -1)).toBe(39);
    expect(neighbourInDirection(40, 0, 1)).toBe(41);
  });

  it('gives walls no neighbours', () => {
    const walls = lineMaze(['0-1']);
    const adj = buildAdjacency(walls);
    expect(adj[10]).toEqual([]); // (1,1) is a structural wall
    // Only edge room0-room1 is carved, so corridor cell 1 is the one open neighbour.
    expect(openNeighbours(walls, cellOfRoom(0))).toEqual([1]);
    expect(walls[9]).toBe(true); // corridor towards room 5 stays a wall
  });
});

describe('shortest path with checkpoint order', () => {
  it('walks a straight line of rooms', () => {
    const walls = lineMaze(['0-1', '1-2', '2-3', '3-4']);
    // start room 0 (cell 0), exit room 4 (cell 8), checkpoints along the way.
    const solution = solveOptimal({
      walls,
      start: cellOfRoom(0),
      exit: cellOfRoom(4),
      checkpoints: [cellOfRoom(1), cellOfRoom(2), cellOfRoom(3)] as [Cell, Cell, Cell],
    });
    expect(solution?.moves).toBe(8);
    expect(solution?.path[0]).toBe(cellOfRoom(0));
    expect(solution?.path.at(-1)).toBe(cellOfRoom(4));
    expect(solution?.checkpointMoves).toEqual([2, 4, 6]);
  });

  it('enforces checkpoint ORDER by backtracking when an unordered walk would be shorter', () => {
    const walls = lineMaze(['0-1', '1-2', '2-3', '3-4']);
    // CP1 at room 3, CP2 at room 1, CP3 at room 4, exit at room 2.
    const input = {
      walls,
      start: cellOfRoom(0),
      exit: cellOfRoom(2),
      checkpoints: cells(3, 1, 4) as [Cell, Cell, Cell],
    };
    expect(shortestPathLength(input)).toBe(20);
    const cmp = compareOrderedVsUnordered(input);
    expect(cmp.orderedDistance).toBe(20);
    expect(cmp.distance).toBe(12); // ignoring order you would stroll 0→…→4 (8) then back to 2 (+4)
    const solution = solveOptimal(input)!;
    expect(solution.moves).toBe(solution.path.length - 1);
    // Walk 0→3 (6, CP1), back to 1 (+4, CP2), out to 4 (+6, CP3), back to exit 2 (+4).
    expect(solution.checkpointMoves).toEqual([6, 10, 16]);
  });

  it('does not count a checkpoint that is stepped on out of order', () => {
    const walls = lineMaze(['0-1', '1-2', '2-3', '3-4']);
    // CP1 at room 3, CP2 at room 1, CP3 at room 2, exit at room 4.
    const input = {
      walls,
      start: cellOfRoom(0),
      exit: cellOfRoom(4),
      checkpoints: cells(3, 1, 2) as [Cell, Cell, Cell],
    };
    // 0→3 collects CP1 at move 6; back to 1 collects CP2 at move 10; room 2
    // collects CP3 at move 12; exit at move 16.
    expect(shortestPathLength(input)).toBe(16);
    const solution = solveOptimal(input)!;
    expect(solution.checkpointMoves).toEqual([6, 10, 12]);
  });

  it('searches the (cell, progress) product graph, not a fixed route', () => {
    // Square of rooms 0-1-6-5-0 plus a spur to room 2. Start 5, exit 2.
    // Checkpoints: 1 at room 1, 2 at room 0, 3 at room 2 (which is also EXIT).
    const walls = lineMaze(['0-1', '1-6', '6-5', '5-0', '1-2']);
    const input = {
      walls,
      start: cellOfRoom(5),
      exit: cellOfRoom(2),
      checkpoints: cells(1, 0, 2) as [Cell, Cell, Cell],
    };
    const solution = solveOptimal(input)!;
    // 5 → 0 (room 0 is CP2, ignored) → 1 (CP1, move 4) → 0 (CP2, move 6)
    // → 1 (move 8) → 2 (CP3 + EXIT, move 10).
    expect(solution.checkpointMoves).toEqual([4, 6, 10]);
    expect(solution.moves).toBe(10);
    // Without checkpoint order the same trip takes 6 moves (5→6→1→2).
    expect(compareOrderedVsUnordered(input).distance).toBe(6);
  });

  it('returns null for an unsolvable maze (exit walled off)', () => {
    // Only rooms 0-1 connected; start at room 0, exit at room 24 (isolated).
    const walls = lineMaze(['0-1']);
    expect(
      solveOptimal({
        walls,
        start: cellOfRoom(0),
        exit: cellOfRoom(24),
        checkpoints: cells(1, 2, 3) as [Cell, Cell, Cell],
      }),
    ).toBeNull();
    expect(
      shortestPathLength({
        walls,
        start: cellOfRoom(0),
        exit: cellOfRoom(24),
        checkpoints: cells(1, 2, 3) as [Cell, Cell, Cell],
      }),
    ).toBe(Infinity);
  });

  it('returns null when a checkpoint is on a wall', () => {
    const walls = lineMaze(['0-1', '1-2', '2-3', '3-4']);
    expect(
      solveOptimal({
        walls,
        start: cellOfRoom(0),
        exit: cellOfRoom(4),
        checkpoints: [cellOfRoom(1), 10, cellOfRoom(3)],
      }),
    ).toBeNull();
  });

  it('never steps through a wall on the reconstructed path', () => {
    const maze = buildFallbackMaze();
    const solution = solveOptimal({
      walls: maze.walls,
      start: maze.start,
      exit: maze.exit,
      checkpoints: maze.checkpoints,
    })!;
    expect(solution.moves).toBe(48);
    for (let i = 1; i < solution.path.length; i++) {
      const prev = solution.path[i - 1];
      const cur = solution.path[i];
      expect(maze.walls[cur]).toBe(false);
      expect(Math.abs(Math.floor(prev / 9) - Math.floor(cur / 9)) + Math.abs((prev % 9) - (cur % 9))).toBe(1);
      expect(openNeighbours(maze.walls, prev)).toContain(cur);
    }
  });
});
