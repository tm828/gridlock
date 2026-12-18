/**
 * Shared helpers for the GRIDLOCK end-to-end suite.
 *
 * The solver here is an INDEPENDENT breadth-first search over the board as it
 * is rendered in the DOM (it does not import any app code), so the suite
 * cross-checks the real UI and the app's own generator/solver at the same time.
 */
import { chromium } from 'playwright-core';

export const EDGE_PATH =
  process.env.GRIDLOCK_BROWSER ||
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';

export const BASE_URL = process.env.GRIDLOCK_URL || 'http://localhost:4173/';

export async function launchBrowser() {
  return chromium.launch({
    executablePath: EDGE_PATH,
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });
}

/** Read the rendered 9x9 board: walls, start, exit and ordered checkpoints. */
export async function readBoard(page) {
  return page.evaluate(() => {
    const cells = [...document.querySelectorAll('[data-testid="board"] [data-cell]')];
    const walls = new Array(81).fill(false);
    let start = -1;
    let exit = -1;
    const checkpoints = [null, null, null];
    for (const el of cells) {
      const cell = Number(el.getAttribute('data-cell'));
      const wall = el.getAttribute('data-wall') === 'true';
      walls[cell] = wall;
      if (wall) continue;
      const label = el.getAttribute('aria-label') || '';
      if (label.startsWith('Start')) start = cell;
      else if (label.startsWith('Exit')) exit = cell;
      else {
        const match = label.match(/^Checkpoint (\d)/);
        if (match) checkpoints[Number(match[1]) - 1] = cell;
      }
    }
    return { walls, start, exit, checkpoints, count: cells.length };
  });
}

/**
 * Independent BFS over (cell, checkpointsCollected) states.
 * Returns { path, moves } for the optimal route, or null when unsolvable.
 * `avoid` is an optional Set of cells that may not be entered.
 */
export function solveOptimal({ walls, start, exit, checkpoints, avoid = new Set() }) {
  const key = (cell, collected) => cell * 4 + collected;
  const previous = new Map();
  const startKey = key(start, 0);
  previous.set(startKey, null);
  const queue = [[start, 0]];
  for (let head = 0; head < queue.length; head++) {
    const [cell, collected] = queue[head];
    if (cell === exit && collected === 3) {
      const path = [];
      let cursor = key(cell, collected);
      while (cursor !== null) {
        path.push(Math.floor(cursor / 4));
        cursor = previous.get(cursor);
      }
      return { path: path.reverse(), moves: path.length - 1 };
    }
    const row = Math.floor(cell / 9);
    const col = cell % 9;
    for (const [dr, dc] of [
      [-1, 0],
      [1, 0],
      [0, -1],
      [0, 1],
    ]) {
      const nr = row + dr;
      const nc = col + dc;
      if (nr < 0 || nr > 8 || nc < 0 || nc > 8) continue;
      const next = nr * 9 + nc;
      if (walls[next] || avoid.has(next)) continue;
      let nextCollected = collected;
      if (nextCollected < 3 && next === checkpoints[nextCollected]) nextCollected += 1;
      const nextKey = key(next, nextCollected);
      if (previous.has(nextKey)) continue;
      previous.set(nextKey, key(cell, collected));
      queue.push([next, nextCollected]);
    }
  }
  return null;
}

export function directionBetween(from, to) {
  const dr = Math.floor(to / 9) - Math.floor(from / 9);
  const dc = (to % 9) - (from % 9);
  if (dr === -1) return 'up';
  if (dr === 1) return 'down';
  if (dc === -1) return 'left';
  if (dc === 1) return 'right';
  throw new Error(`cells ${from} and ${to} are not adjacent`);
}

const KEY_FOR_DIRECTION = { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' };

/** Walk a path of cells with the keyboard, one key press per step. */
export async function walkPathWithKeys(page, path, { delayMs = 15 } = {}) {
  for (let i = 1; i < path.length; i++) {
    const dir = directionBetween(path[i - 1], path[i]);
    await page.keyboard.press(KEY_FOR_DIRECTION[dir]);
    if (delayMs) await page.waitForTimeout(delayMs);
  }
}

/** Current HUD values. */
export async function readHud(page) {
  return page.evaluate(() => {
    const text = (testId) => document.querySelector(`[data-testid="${testId}"]`)?.textContent?.trim() ?? null;
    const nodes = [...document.querySelectorAll('.cp-track .cp-node')].map((el) => ({
      state: el.getAttribute('data-state'),
      exit: el.getAttribute('data-exit') === 'true',
    }));
    const player = document.querySelector('[data-testid="player"]');
    const style = player ? getComputedStyle(player) : null;
    return {
      moves: Number(text('moves')),
      timer: text('timer'),
      checkpoints: nodes.filter((n) => !n.exit).map((n) => n.state),
      exitNode: nodes.find((n) => n.exit)?.state ?? null,
      playerRow: style ? Number(style.getPropertyValue('--row')) : null,
      playerCol: style ? Number(style.getPropertyValue('--col')) : null,
      playerCell: style ? Number(style.getPropertyValue('--row')) * 9 + Number(style.getPropertyValue('--col')) : null,
    };
  });
}

/** Poll a predicate until it is truthy or the timeout elapses. */
export async function waitFor(page, fn, { timeout = 6000, interval = 80, label = 'condition' } = {}) {
  const started = Date.now();
  let last;
  while (Date.now() - started < timeout) {
    last = await fn();
    if (last) return last;
    await page.waitForTimeout(interval);
  }
  throw new Error(`Timed out waiting for ${label}`);
}

/** Read the persisted player store from localStorage. */
export async function readStore(page) {
  return page.evaluate(() => {
    const raw = window.localStorage.getItem('gridlock:v1:player');
    return raw ? JSON.parse(raw) : null;
  });
}

/** Today's UTC date key, mirroring how the game names days. */
export function utcDateKey(date = new Date()) {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}
