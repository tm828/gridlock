import { describe, expect, it } from 'vitest';
import {
  ROOM_EDGES,
  buildFallbackMaze,
  buildMaze,
  placeCheckpointsAlongRoute,
  roomEdgeKey,
  wallsFromOpenEdges,
} from './maze';
import { createRng, seedForAttempt } from './seed';
import { buildAdjacency, openNeighbours } from './solver';
import {
  GRID_SIZE,
  cellOfRoom,
  isFixedWallCell,
  isRoomCell,
  rowOf,
  colOf,
} from './types';
import { validateMazeShape, validateRoute } from './validate';

const OPTIONS = { extraMin: 3, extraMax: 5 };

describe('maze structure', () => {
  it('has 25 rooms at (even, even), 16 structural walls and 40 corridor cells', () => {
    let rooms = 0;
    let fixedWalls = 0;
    let corridors = 0;
    for (let cell = 0; cell < 81; cell++) {
      if (isRoomCell(cell)) rooms++;
      else if (isFixedWallCell(cell)) fixedWalls++;
      else corridors++;
    }
    expect(rooms).toBe(25);
    expect(fixedWalls).toBe(16);
    expect(corridors).toBe(40);
    expect(ROOM_EDGES).toHaveLength(40);
  });

  it('turns open edges into a consistent wall grid', () => {
    const open = new Set<number>();
    for (let i = 0; i + 1 < 25; i++) open.add(roomEdgeKey(i, i + 1));
    const validOpen = ROOM_EDGES.filter((e) => open.has(e.key)).length;
    expect(validOpen).toBe(20); // row ends are not lattice-adjacent
    const walls = wallsFromOpenEdges(open);
    expect(walls.filter(Boolean)).toHaveLength(16 + (40 - validOpen));
    expect(validateMazeShape(walls)).toEqual([]);
  });
});

describe('randomized DFS generator', () => {
  const seed = 1399491460;

  it('produces fully connected spanning-tree mazes across 300 seeds', () => {
    for (let i = 0; i < 300; i++) {
      const maze = buildMaze(createRng(seedForAttempt(seed, i)), OPTIONS);
      if (!maze) continue;
      expect(validateMazeShape(maze.walls)).toEqual([]);

      // Every room reachable from START, and START/EXIT are distinct rooms.
      const adj = buildAdjacency(maze.walls);
      const seen = new Set<number>([maze.start]);
      const queue = [maze.start];
      for (let h = 0; h < queue.length; h++) {
        for (const next of adj[queue[h]]) if (!seen.has(next)) seen.add(next), queue.push(next);
      }
      for (let r = 0; r < 25; r++) expect(seen.has(cellOfRoom(r))).toBe(true);
      expect(maze.start).not.toBe(maze.exit);
    }
  });

  it('is deterministic for a given seed and different for different seeds', () => {
    const a = buildMaze(createRng(42), OPTIONS);
    const b = buildMaze(createRng(42), OPTIONS);
    const c = buildMaze(createRng(43), OPTIONS);
    expect(a).toEqual(b);
    expect(a?.walls).not.toEqual(c?.walls);
  });

  it('adds between extraMin and extraMax alternative passages', () => {
    for (let i = 0; i < 100; i++) {
      const maze = buildMaze(createRng(seedForAttempt(seed, i + 500)), OPTIONS);
      if (!maze) continue;
      // Spanning tree has 24 edges; each extra passage adds exactly one.
      expect(maze.passages).toBe(24 + maze.loops);
      expect(maze.loops).toBeGreaterThanOrEqual(3);
      expect(maze.loops).toBeLessThanOrEqual(5);
    }
  });

  it('places 3 distinct checkpoints on the route, never on START or EXIT', () => {
    for (let i = 0; i < 200; i++) {
      const maze = buildMaze(createRng(seedForAttempt(seed, i + 900)), OPTIONS);
      if (!maze) continue;
      const { start, exit, checkpoints, route, walls } = maze;
      expect(checkpoints).toHaveLength(3);
      expect(new Set([start, exit, ...checkpoints]).size).toBe(5);
      for (const cp of checkpoints) expect(walls[cp]).toBe(false);
      expect(validateRoute({ walls, start, exit, checkpoints }, route)).toEqual([]);
      // Checkpoints appear on the route in the required order.
      const i1 = route.indexOf(checkpoints[0]);
      const i2 = route.indexOf(checkpoints[1]);
      const i3 = route.indexOf(checkpoints[2]);
      expect(i1).toBeGreaterThan(0);
      expect(i2).toBeGreaterThan(i1);
      expect(i3).toBeGreaterThan(i2);
      expect(i3).toBeLessThan(route.length - 1);
      // A route is a simple path: no cell is visited twice.
      expect(new Set(route).size).toBe(route.length);
    }
  });

  it('places checkpoints strictly in order even on a minimal 5-room route', () => {
    const placed = placeCheckpointsAlongRoute([0, 1, 2, 3, 4], createRng(7));
    expect(placed).not.toBeNull();
    expect(placed!.checkpoints).toEqual([cellOfRoom(1), cellOfRoom(2), cellOfRoom(3)]);
    expect(placed!.route).toHaveLength(9);
  });

  it('refuses routes too short to host three checkpoints', () => {
    expect(placeCheckpointsAlongRoute([0, 1, 2, 3], createRng(7))).toBeNull();
    expect(placeCheckpointsAlongRoute([0, 1, 2], createRng(7))).toBeNull();
  });

  it('never opens an edge that is not an orthogonal room-to-room edge', () => {
    const maze = buildMaze(createRng(7), OPTIONS)!;
    for (let cell = 0; cell < 81; cell++) {
      if (maze.walls[cell]) continue;
      for (const next of openNeighbours(maze.walls, cell)) {
        const manhattan = Math.abs(rowOf(cell) - rowOf(next)) + Math.abs(colOf(cell) - colOf(next));
        expect(manhattan).toBe(1);
      }
    }
    expect(GRID_SIZE).toBe(9);
  });
});

describe('fallback generator', () => {
  it('produces a valid, fully connected serpentine maze with a 48-move optimum', () => {
    const maze = buildFallbackMaze();
    expect(validateMazeShape(maze.walls)).toEqual([]);
    expect(validateRoute(
      { walls: maze.walls, start: maze.start, exit: maze.exit, checkpoints: maze.checkpoints },
      maze.route,
    )).toEqual([]);
    expect(maze.route).toHaveLength(49);
    expect(maze.routeRooms).toHaveLength(25);
    expect(new Set(maze.routeRooms).size).toBe(25);
    expect(maze.passages).toBe(24);
    expect(maze.loops).toBe(0);
    // Adjacent rooms in the route differ by one step on the lattice.
    for (let i = 0; i + 1 < maze.routeRooms.length; i++) {
      const a = maze.routeRooms[i];
      const b = maze.routeRooms[i + 1];
      const d = Math.abs(Math.floor(a / 5) - Math.floor(b / 5)) + Math.abs((a % 5) - (b % 5));
      expect(d).toBe(1);
    }
    expect(rowOf(maze.start)).toBe(0);
    expect(colOf(maze.start)).toBe(0);
  });

  it('is deterministic', () => {
    expect(buildFallbackMaze()).toEqual(buildFallbackMaze());
  });
});
