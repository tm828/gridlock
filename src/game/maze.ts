/**
 * Procedural maze generation.
 *
 * Layout: 25 rooms on a 5x5 lattice, placed at the (even, even) cells of the
 * 9x9 board. Mixed-parity cells are passages (open only when the edge between
 * the two rooms they separate is carved); (odd, odd) cells are solid walls.
 *
 * 1. A randomized depth-first search produces a spanning tree (a perfect maze).
 * 2. A small number of extra passages are opened to create alternative routes.
 * 3. Start and exit are chosen as the farthest-apart pair of rooms.
 * 4. Checkpoints 1-3 are placed in order along the spanning-tree route from
 *    start to exit, which guarantees a valid ordered solution exists.
 *
 * The function is pure: all randomness comes from the supplied seeded Rng.
 */

import type { Rng } from './seed';
import {
  TOTAL_CELLS as CELL_COUNT,
  ROOM_GRID,
  cellAt,
  cellOfRoom,
  type Cell,
  type WallGrid,
} from './types';

const ROOM_COUNT = ROOM_GRID * ROOM_GRID;
const EDGE_STRIDE = ROOM_COUNT;

export interface BuildMazeOptions {
  /** Inclusive range for the number of extra passages (loops). */
  extraMin: number;
  extraMax: number;
}

export interface BuiltMaze {
  walls: WallGrid;
  start: Cell;
  exit: Cell;
  checkpoints: [Cell, Cell, Cell];
  /** A guaranteed-valid route (start → 1 → 2 → 3 → exit) in cell coordinates. */
  route: Cell[];
  /** Rooms visited by `route`, in order. */
  routeRooms: number[];
  passages: number;
  loops: number;
}

interface RoomEdge {
  a: number;
  b: number;
  key: number;
  /** Index of the corridor cell sitting between the two rooms. */
  corridor: Cell;
}

const rowOfRoom = (room: number): number => Math.floor(room / ROOM_GRID);
const colOfRoom = (room: number): number => room % ROOM_GRID;
const edgeKey = (a: number, b: number): number => (a < b ? a * EDGE_STRIDE + b : b * EDGE_STRIDE + a);

/** Public alias used by tests and validation tooling. */
export const roomEdgeKey = edgeKey;

/** All 40 room-to-room edges on the 5x5 lattice. */
export const ROOM_EDGES: readonly RoomEdge[] = buildRoomEdges();

function buildRoomEdges(): RoomEdge[] {
  const edges: RoomEdge[] = [];
  for (let r = 0; r < ROOM_GRID; r++) {
    for (let c = 0; c < ROOM_GRID; c++) {
      const a = r * ROOM_GRID + c;
      if (c + 1 < ROOM_GRID) {
        const b = r * ROOM_GRID + (c + 1);
        edges.push({ a, b, key: edgeKey(a, b), corridor: cellAt(r * 2, c * 2 + 1) });
      }
      if (r + 1 < ROOM_GRID) {
        const b = (r + 1) * ROOM_GRID + c;
        edges.push({ a, b, key: edgeKey(a, b), corridor: cellAt(r * 2 + 1, c * 2) });
      }
    }
  }
  return edges;
}

const EDGE_BY_KEY = new Map<number, RoomEdge>(ROOM_EDGES.map((e) => [e.key, e]));

function roomNeighbours(room: number): number[] {
  const r = rowOfRoom(room);
  const c = colOfRoom(room);
  const out: number[] = [];
  if (r > 0) out.push(room - ROOM_GRID);
  if (r < ROOM_GRID - 1) out.push(room + ROOM_GRID);
  if (c > 0) out.push(room - 1);
  if (c < ROOM_GRID - 1) out.push(room + 1);
  return out;
}

/** Turn a set of open room edges into the 9x9 wall grid. */
export function wallsFromOpenEdges(openEdges: ReadonlySet<number>): WallGrid {
  const walls: WallGrid = new Array(CELL_COUNT).fill(false);
  for (let cell = 0; cell < CELL_COUNT; cell++) {
    const r = Math.floor(cell / 9);
    const c = cell % 9;
    if (r % 2 === 1 && c % 2 === 1) walls[cell] = true;
  }
  for (const edge of ROOM_EDGES) {
    if (!openEdges.has(edge.key)) walls[edge.corridor] = true;
  }
  return walls;
}

/** BFS distances (in room steps) from a source room over the open edge set. */
function roomDistances(source: number, openEdges: ReadonlySet<number>): number[] {
  const dist = new Array<number>(ROOM_COUNT).fill(-1);
  dist[source] = 0;
  const queue = [source];
  for (let head = 0; head < queue.length; head++) {
    const room = queue[head];
    for (const next of roomNeighbours(room)) {
      if (dist[next] === -1 && openEdges.has(edgeKey(room, next))) {
        dist[next] = dist[room] + 1;
        queue.push(next);
      }
    }
  }
  return dist;
}

/** Interleave rooms and the corridor cells between them into a cell route. */
function expandRoomRoute(rooms: readonly number[]): Cell[] {
  const cells: Cell[] = [];
  for (let i = 0; i < rooms.length; i++) {
    cells.push(cellOfRoom(rooms[i]));
    if (i + 1 < rooms.length) {
      const edge = EDGE_BY_KEY.get(edgeKey(rooms[i], rooms[i + 1]));
      if (!edge) throw new Error('maze: route uses non-adjacent rooms');
      cells.push(edge.corridor);
    }
  }
  return cells;
}

/** Random jitter of -2..2 percentage points around a fraction of a route. */
function jitter(rng: Rng): number {
  return rng.int(5) - 2;
}

const clamp = (value: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, value));

/** Place three checkpoints at roughly 25 / 50 / 75 % along an ordered room route. */
export function placeCheckpointsAlongRoute(
  routeRooms: readonly number[],
  rng: Rng,
): { checkpoints: [Cell, Cell, Cell]; route: Cell[] } | null {
  const steps = routeRooms.length - 1;
  // Interior rooms available for checkpoints are steps 1..steps-1.
  if (steps < 4) return null;

  const p1 = clamp(Math.round(steps * 0.25) + jitter(rng), 1, steps - 3);
  const p2 = clamp(Math.round(steps * 0.5) + jitter(rng), p1 + 1, steps - 2);
  const p3 = clamp(Math.round(steps * 0.75) + jitter(rng), p2 + 1, steps - 1);

  return {
    checkpoints: [cellOfRoom(routeRooms[p1]), cellOfRoom(routeRooms[p2]), cellOfRoom(routeRooms[p3])],
    route: expandRoomRoute(routeRooms),
  };
}

/**
 * Generate one maze candidate from the seeded RNG.
 * Returns null when the spanning-tree route is too short to host three
 * checkpoints (the caller should then try another candidate).
 */
export function buildMaze(rng: Rng, options: BuildMazeOptions): BuiltMaze | null {
  /* 1. Randomized DFS spanning tree -------------------------------------- */
  const root = rng.int(ROOM_COUNT);
  const visited = new Array<boolean>(ROOM_COUNT).fill(false);
  const treeAdj: number[][] = Array.from({ length: ROOM_COUNT }, () => []);
  const treeEdges = new Set<number>();
  const openEdges = new Set<number>();

  const stack: number[] = [root];
  visited[root] = true;
  while (stack.length > 0) {
    const current = stack[stack.length - 1];
    const unvisited = roomNeighbours(current).filter((n) => !visited[n]);
    if (unvisited.length === 0) {
      stack.pop();
      continue;
    }
    const next = rng.pick(unvisited);
    visited[next] = true;
    const key = edgeKey(current, next);
    treeEdges.add(key);
    openEdges.add(key);
    treeAdj[current].push(next);
    treeAdj[next].push(current);
    stack.push(next);
  }

  /* 2. Extra passages (alternative routes) -------------------------------- */
  const candidates = rng.shuffle(ROOM_EDGES.filter((e) => !treeEdges.has(e.key)));
  const extra = options.extraMin + rng.int(options.extraMax - options.extraMin + 1);
  let loops = 0;
  for (let i = 0; i < candidates.length && loops < extra; i++) {
    openEdges.add(candidates[i].key);
    loops += 1;
  }

  /* 3. Start / exit: the farthest-apart pair of rooms ----------------------- */
  let bestDistance = -1;
  const farthestPairs: Array<[number, number]> = [];
  for (let a = 0; a < ROOM_COUNT; a++) {
    const dist = roomDistances(a, openEdges);
    for (let b = a + 1; b < ROOM_COUNT; b++) {
      if (dist[b] > bestDistance) {
        bestDistance = dist[b];
        farthestPairs.length = 0;
        farthestPairs.push([a, b]);
      } else if (dist[b] === bestDistance) {
        farthestPairs.push([a, b]);
      }
    }
  }
  const [startRoom, exitRoom] = rng.pick(farthestPairs);

  /* Route along the spanning tree (guaranteed simple path) ------------------ */
  const parent = new Array<number>(ROOM_COUNT).fill(-1);
  parent[startRoom] = startRoom;
  const queue = [startRoom];
  for (let head = 0; head < queue.length; head++) {
    const room = queue[head];
    if (room === exitRoom) break;
    for (const next of treeAdj[room]) {
      if (parent[next] === -1) {
        parent[next] = room;
        queue.push(next);
      }
    }
  }
  if (parent[exitRoom] === -1) return null; // unreachable: tree always connects
  const routeRooms: number[] = [];
  for (let room = exitRoom; room !== startRoom; room = parent[room]) routeRooms.push(room);
  routeRooms.push(startRoom);
  routeRooms.reverse();

  /* 4. Checkpoints along the route ----------------------------------------- */
  const placed = placeCheckpointsAlongRoute(routeRooms, rng);
  if (!placed) return null;

  return {
    walls: wallsFromOpenEdges(openEdges),
    start: cellOfRoom(startRoom),
    exit: cellOfRoom(exitRoom),
    checkpoints: placed.checkpoints,
    route: placed.route,
    routeRooms,
    passages: openEdges.size,
    loops,
  };
}

/**
 * Fallback generator: a serpentine corridor that visits every room exactly
 * once. It cannot fail, is trivially solvable, and has a known optimum of 48
 * moves. Used only if every randomized candidate is rejected.
 */
export function buildFallbackMaze(): BuiltMaze {
  const routeRooms: number[] = [];
  for (let r = 0; r < ROOM_GRID; r++) {
    for (let i = 0; i < ROOM_GRID; i++) {
      const c = r % 2 === 0 ? i : ROOM_GRID - 1 - i;
      routeRooms.push(r * ROOM_GRID + c);
    }
  }
  const openEdges = new Set<number>();
  for (let i = 0; i + 1 < routeRooms.length; i++) {
    openEdges.add(edgeKey(routeRooms[i], routeRooms[i + 1]));
  }
  const steps = routeRooms.length - 1;
  const checkpoints: [Cell, Cell, Cell] = [
    cellOfRoom(routeRooms[Math.round(steps * 0.25)]),
    cellOfRoom(routeRooms[Math.round(steps * 0.5)]),
    cellOfRoom(routeRooms[Math.round(steps * 0.75)]),
  ];
  return {
    walls: wallsFromOpenEdges(openEdges),
    start: cellOfRoom(routeRooms[0]),
    exit: cellOfRoom(routeRooms[steps]),
    checkpoints,
    route: expandRoomRoute(routeRooms),
    routeRooms,
    passages: openEdges.size,
    loops: 0,
  };
}
