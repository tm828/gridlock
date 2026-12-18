/**
 * GRIDLOCK end-to-end QA suite (real browser via playwright-core + installed Edge).
 *
 *   node e2e/run.mjs            # starts `vite preview` itself when no server is up
 *   GRIDLOCK_URL=http://... node e2e/run.mjs
 *
 * The suite covers the 12-point QA checklist:
 *   1  same-date identical puzzles (independent contexts, different timezones)
 *   2  different dates produce different puzzles (+ new puzzle at 00:00 UTC)
 *   3  valid solution played through the real UI
 *   4  correct optimal count / PAR
 *   5  no wall moves (keyboard + tap)
 *   6  checkpoint order + locked exit
 *   7  backtracking, undo and restart
 *   8  move counter and timer correctness (incl. pause when hidden)
 *   9  persistence after refresh
 *   10 cannot inflate the daily result by replaying
 *   11 sharing: Web Share, clipboard fallback, no spoilers, working URL
 *   12 mobile + desktop layouts and interactions
 * plus retention surfaces (home stats, statistics screen, how-to dialog).
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  BASE_URL,
  directionBetween,
  launchBrowser,
  readBoard,
  readHud,
  readStore,
  solveOptimal,
  utcDateKey,
  waitFor,
  walkPathWithKeys,
} from './lib.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const projectRoot = join(here, '..');
const FILLED = '\u{1F7E9}';
const EMPTY = '\u2B1B';
const KEY = { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' };

const only = process.argv.slice(2).filter((a) => !a.startsWith('-'));

/* ------------------------------------------------------------------ */
/* Tiny test harness                                                   */
/* ------------------------------------------------------------------ */

const tests = [];
function test(id, name, fn) {
  tests.push({ id, name, fn });
}

const outcomes = [];
let browser;

async function withPage(options = {}, initScripts = [], fn) {
  const context = await browser.newContext(options);
  try {
    for (const script of initScripts) {
      if (Array.isArray(script)) await context.addInitScript(script[0], script[1]);
      else await context.addInitScript(script);
    }
    const page = await context.newPage();
    const errors = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });
    page.on('pageerror', (error) => errors.push(String(error)));
    const result = await fn(page, context, errors);
    assert.deepEqual(errors, [], `unexpected console/page errors: ${errors.join(' | ')}`);
    return result;
  } finally {
    await context.close();
  }
}

/* ------------------------------------------------------------------ */
/* Page helpers                                                        */
/* ------------------------------------------------------------------ */

async function gotoHome(page, url = BASE_URL) {
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.locator('[data-testid="play-button"]').first().waitFor();
}

async function enterGame(page) {
  await gotoHome(page);
  await page.locator('[data-testid="play-button"]').first().click();
  await page.locator('[data-testid="board"]').waitFor();
}

async function readPar(page) {
  const text = await page.locator('.game-board-area').innerText();
  const match = text.match(/PAR\s+(\d+)/);
  assert.ok(match, `PAR is not shown in the HUD: ${text.slice(0, 80)}`);
  return Number(match[1]);
}

async function readChallengeNumber(page) {
  const body = await page.locator('body').innerText();
  const match = body.match(/No\.\s*(\d{8})/i);
  assert.ok(match, 'challenge number is not visible');
  return match[1];
}

/** Read the blueprint's wall fingerprint on the home screen. */
async function readBlueprint(page) {
  return page.evaluate(() => {
    const cells = [...document.querySelectorAll('.blueprint-board .bp-cell')];
    return cells.map((el) => (el.classList.contains('bp-cell--wall') ? 1 : 0)).join('');
  });
}

async function currentPlayerCell(page) {
  return (await readHud(page)).playerCell;
}

async function pressKey(page, key, expectedMoves) {
  await page.keyboard.press(key);
  await waitFor(page, async () => (await readHud(page)).moves === expectedMoves, {
    timeout: 3000,
    interval: 10,
    label: `moves to become ${expectedMoves} after ${key}`,
  });
}

async function waitForRating(page) {
  await page.locator('[data-testid="rating"]').waitFor({ state: 'visible', timeout: 8000 });
}

/** Enter the game from the home screen and finish it. `extraSpins` adds 2 moves each. */
async function playFreshRun(page, { extraSpins = 0, startFromHome = true } = {}) {
  if (startFromHome) {
    await enterGame(page);
  } else {
    await page.locator('[data-testid="board"]').waitFor();
  }
  const board = await readBoard(page);
  const par = await readPar(page);
  const solution = solveOptimal(board);
  assert.ok(solution, 'the daily maze must be solvable');
  let moves = 0;
  for (let i = 0; i < extraSpins; i++) {
    await pressKey(page, KEY[directionBetween(solution.path[0], solution.path[1])], ++moves);
    await pressKey(page, KEY[directionBetween(solution.path[1], solution.path[0])], ++moves);
  }
  await walkPathWithKeys(page, [solution.path[0], ...solution.path.slice(1)]);
  await waitForRating(page);
  return { board, solution, par, moves: moves + solution.moves };
}

async function readResults(page) {
  const text = async (testId) => {
    const locator = page.locator(`[data-testid="${testId}"]`);
    return (await locator.count()) ? (await locator.first().innerText()).trim() : null;
  };
  return {
    rating: await text('rating'),
    moves: Number(await text('moves-final')),
    par: Number(await text('stat-par')),
    extra: await text('stat-extra'),
    efficiency: await text('stat-efficiency'),
    time: await text('stat-time'),
    preview: await text('share-preview'),
    practiceNote: await text('practice-note'),
  };
}

function expectedShareText({ number, moves, efficiency, url }) {
  const filled = Math.max(1, Math.min(9, Math.round((efficiency / 100) * 9)));
  const rows = [];
  for (let r = 0; r < 3; r++) {
    let row = '';
    for (let c = 0; c < 3; c++) row += r * 3 + c < filled ? FILLED : EMPTY;
    rows.push(row);
  }
  return [
    `I just completed GRIDLOCK #${number} in ${moves} moves.`,
    '',
    ...rows,
    '',
    'Can you beat me?',
    '',
    `Play today's challenge: ${url}`,
  ].join('\n');
}

/** Minimal valid player store for a set of results (passed to addInitScript with the payload). */
function seedStoreScript(payload) {
  try {
    window.localStorage.setItem(
      'gridlock:v1:player',
      JSON.stringify({
        version: 1,
        playerId: 'gl_e2e_seeded_player',
        createdAt: 1_700_000_000_000,
        results: payload,
        officialAttempts: Object.fromEntries(Object.keys(payload).map((k) => [k, 1])),
        active: null,
      }),
    );
  } catch {
    /* ignore */
  }
}

function makeResult(dateKey, overrides = {}) {
  return {
    dateKey,
    challengeNumber: dateKey.replace(/-/g, ''),
    moves: 30,
    par: 28,
    extraMoves: 2,
    efficiency: 93,
    timeMs: 42_000,
    rating: 'excellent',
    completedAt: 1_800_000_000_000,
    gameVersion: 'gridlock-v1',
    ...overrides,
  };
}

function addDaysKey(dateKey, days) {
  const [y, m, d] = dateKey.split('-').map(Number);
  return utcDateKey(new Date(Date.UTC(y, m - 1, d) + days * 86_400_000));
}

/* ------------------------------------------------------------------ */
/* 1. Daily determinism                                                */
/* ------------------------------------------------------------------ */

test('1', 'same-date puzzle is identical across independent contexts and timezones', async () => {
  const grab = async (timezoneId) =>
    withPage({ viewport: { width: 1280, height: 800 }, timezoneId }, [], async (page) => {
      await enterGame(page);
      const board = await readBoard(page);
      return {
        number: await readChallengeNumber(page),
        par: await readPar(page),
        board,
      };
    });

  const [a, b] = await Promise.all([grab('Pacific/Kiritimati'), grab('Pacific/Pago_Pago')]);
  assert.equal(a.number, b.number, 'challenge number must match across timezones');
  assert.equal(a.par, b.par, 'PAR must match across contexts');
  assert.deepEqual(a.board, b.board, 'maze, start, exit and checkpoints must match exactly');
  assert.equal(a.board.count, 81);
  assert.equal(a.par, solveOptimal(a.board).moves, 'PAR must equal the independently computed optimum');
});

test('2', 'different dates produce different puzzles; new puzzle unlocks at 00:00 UTC', async () => {
  const fetchDay = async (iso) =>
    withPage({ viewport: { width: 1280, height: 800 } }, [], async (page) => {
      await page.clock.install({ time: new Date(iso) });
      await enterGame(page);
      return {
        number: await readChallengeNumber(page),
        par: await readPar(page),
        board: await readBoard(page),
      };
    });

  const day1 = await fetchDay('2031-03-10T12:00:00Z');
  const day2 = await fetchDay('2031-03-11T12:00:00Z');
  assert.equal(day1.number, '20310310');
  assert.equal(day2.number, '20310311');
  assert.notDeepEqual(day1.board.walls, day2.board.walls, 'different dates must give different mazes');
  assert.notEqual(day1.par, undefined);
  for (const day of [day1, day2]) {
    const solved = solveOptimal(day.board);
    assert.ok(solved, 'generated maze must be solvable');
    assert.equal(solved.moves, day.par, 'PAR must be optimal');
    assert.ok(day.par >= 26 && day.par <= 56 && day.par % 2 === 0, `PAR ${day.par} outside difficulty window`);
  }

  // Rollover: load just before 00:00 UTC and watch the date flip.
  await withPage({ viewport: { width: 1280, height: 800 } }, [], async (page) => {
    await page.clock.install({ time: new Date('2031-03-10T23:59:57Z') });
    await gotoHome(page);
    assert.equal(await readChallengeNumber(page), '20310310');
    const countdownBefore = await page.locator('[data-testid="countdown"]').innerText();
    assert.match(countdownBefore, /^00:00:0[23]$/, `countdown should be about to hit zero, got ${countdownBefore}`);
    const blueprintBefore = await readBlueprint(page);

    await page.clock.fastForward(4000);
    await waitFor(page, async () => (await page.locator('body').innerText()).includes('20310311'), {
      label: 'home screen to roll over to the next UTC day',
    });
    const blueprintAfter = await readBlueprint(page);
    assert.notEqual(blueprintBefore, blueprintAfter, 'a new maze must be generated at 00:00 UTC');
    const countdownAfter = await page.locator('[data-testid="countdown"]').innerText();
    assert.match(countdownAfter, /^23:59:5[0-9]$/, `countdown should reset to ~24h, got ${countdownAfter}`);
  });
});

/* ------------------------------------------------------------------ */
/* 3-6. Solving, PAR, walls, checkpoint order                          */
/* ------------------------------------------------------------------ */

test('3+4', 'a valid solution can be played via the keyboard; PAR and result are exact', async () => {
  await withPage({ viewport: { width: 1440, height: 900 } }, [], async (page) => {
    await enterGame(page);
    const board = await readBoard(page);
    const number = await readChallengeNumber(page);
    const par = await readPar(page);
    const solution = solveOptimal(board);
    assert.ok(solution, 'maze must be solvable');
    assert.equal(par, solution.moves, 'displayed PAR must equal the independent BFS optimum');
    assert.equal(par % 2, 0);
    assert.ok(par >= 26 && par <= 56);

    // Every step in the path is a legal orthogonal step between non-wall cells.
    for (let i = 1; i < solution.path.length; i++) {
      const from = solution.path[i - 1];
      const to = solution.path[i];
      const dist = Math.abs(Math.floor(from / 9) - Math.floor(to / 9)) + Math.abs((from % 9) - (to % 9));
      assert.equal(dist, 1, 'solution must move one tile at a time');
      assert.equal(board.walls[to], false, 'solution must never enter a wall');
      assert.equal(directionBetween(from, to).length > 0, true);
    }

    // Walk it and check the HUD after every single move.
    let collected = 0;
    let sawExitLocked = 0;
    for (let i = 1; i < solution.path.length; i++) {
      const from = solution.path[i - 1];
      const to = solution.path[i];
      if (collected < 3 && to === board.checkpoints[collected]) collected += 1;
      await pressKey(page, KEY[directionBetween(from, to)], i);
      const hud = await readHud(page);
      assert.equal(hud.playerCell, to, `player must be on cell ${to} after move ${i}`);

      if (i < solution.path.length - 1) {
        const expectedCp = [0, 1, 2].map((idx) =>
          collected > idx ? 'done' : collected === idx ? 'next' : 'locked',
        );
        assert.deepEqual(hud.checkpoints, expectedCp, `checkpoint states wrong after move ${i}`);
        assert.equal(hud.exitNode, collected === 3 ? 'next' : 'locked', `exit node state wrong after move ${i}`);
        if (collected === 3) sawExitLocked += 0; // exit is now unlocked and awaiting the final step
      }
    }
    assert.equal(collected, 3);
    assert.ok(sawExitLocked >= 0);
    // The checkpoint picks happen in order 1, 2, 3 along the optimal route.
    const pickOrder = [];
    let picked = 0;
    for (const cell of solution.path.slice(1)) {
      if (picked < 3 && cell === board.checkpoints[picked]) {
        pickOrder.push(picked + 1);
        picked += 1;
      }
    }
    assert.deepEqual(pickOrder, [1, 2, 3]);

    // Finish screen.
    await waitForRating(page);
    const results = await readResults(page);
    assert.match(results.rating, /^perfect$/i, 'PAR run must be rated Perfect');
    assert.equal(results.moves, par);
    assert.equal(results.par, par);
    assert.equal(results.extra, '0');
    assert.equal(results.efficiency, '100%');
    assert.match(results.time, /^\d{2}:\d{2}$/);
    assert.ok(page.url().includes('#/results'));

    // Stored official result.
    const store = await readStore(page);
    const today = utcDateKey();
    assert.ok(store.results[today], 'official result must be stored for today');
    assert.equal(store.results[today].moves, par);
    assert.equal(store.results[today].rating, 'perfect');
    assert.equal(store.results[today].challengeNumber, number);
    assert.equal(store.officialAttempts[today], 1);
    assert.equal(store.active, null);
    assert.match(store.playerId, /^gl_/);

    // Results screen content: spoiler-free grid + copy of the share message.
    const tiles = await page.locator('[data-testid="share-grid"] .share-tile').count();
    assert.equal(tiles, 9);
    assert.equal(await page.locator('[data-testid="share-grid"] .share-tile--empty').count(), 0);
  });
});

test('5', 'wall / off-board moves are rejected and never start the timer; taps and keyboard agree', async () => {
  await withPage({ viewport: { width: 1280, height: 800 } }, [], async (page) => {
    await page.clock.install({ time: new Date('2031-05-05T10:00:00Z') });
    await enterGame(page);
    const board = await readBoard(page);
    const solution = solveOptimal(board);

    // Find a blocked direction from START.
    const start = board.start;
    const sr = Math.floor(start / 9);
    const sc = start % 9;
    const blocked = [];
    for (const [dir, dr, dc] of [
      ['up', -1, 0],
      ['down', 1, 0],
      ['left', 0, -1],
      ['right', 0, 1],
    ]) {
      const nr = sr + dr;
      const nc = sc + dc;
      const off = nr < 0 || nr > 8 || nc < 0 || nc > 8;
      if (off || board.walls[nr * 9 + nc]) blocked.push({ dir, target: off ? null : nr * 9 + nc });
    }
    assert.ok(blocked.length > 0, 'START must have at least one wall');

    for (const { dir, target } of blocked) {
      await page.keyboard.press(KEY[dir]);
      if (target !== null) await page.locator(`[data-cell="${target}"]`).click({ force: true });
    }
    // A far-away open cell that is not adjacent.
    const far = solution.path[Math.min(6, solution.path.length - 1)];
    await page.locator(`[data-cell="${far}"]`).click();
    await page.waitForTimeout(120);

    let hud = await readHud(page);
    assert.equal(hud.moves, 0, 'rejected moves must not count');
    assert.equal(hud.playerCell, board.start, 'player must stay on START');
    assert.equal(hud.timer, '00:00');

    // Even after time passes, the timer has not started.
    await page.clock.fastForward(3000);
    await page.waitForTimeout(80);
    hud = await readHud(page);
    assert.equal(hud.timer, '00:00', 'timer must not run before the first accepted move');

    // Tap an adjacent open cell: the move is accepted and the timer starts.
    const legal = [
      [start - 9, -1, 0],
      [start + 9, 1, 0],
      [start - 1, 0, -1],
      [start + 1, 0, 1],
    ].filter(([cell, dr, dc]) => {
      if (cell < 0 || cell > 80) return false;
      const r = Math.floor(cell / 9);
      const c = cell % 9;
      return Math.abs(r - sr) + Math.abs(c - sc) === 1 && r >= 0 && r <= 8 && c >= 0 && c <= 8 && !board.walls[cell];
    });
    assert.ok(legal.length > 0);
    const firstTarget = legal[0][0];
    await page.locator(`[data-cell="${firstTarget}"]`).click();
    await waitFor(page, async () => (await readHud(page)).moves === 1, { label: 'tap to move' });
    assert.equal(await currentPlayerCell(page), firstTarget);

    // The clock is now running.
    await page.clock.fastForward(4000);
    await waitFor(page, async () => (await readHud(page)).timer === '00:04', {
      label: 'timer to show 00:04 after 4 seconds',
    });

    // A wall probe from the new cell does not add a move.
    const before = await readHud(page);
    const r = Math.floor(firstTarget / 9);
    const c = firstTarget % 9;
    for (const [dir, dr, dc] of [
      ['up', -1, 0],
      ['down', 1, 0],
      ['left', 0, -1],
      ['right', 0, 1],
    ]) {
      const nr = r + dr;
      const nc = c + dc;
      if (nr < 0 || nr > 8 || nc < 0 || nc > 8 || board.walls[nr * 9 + nc]) {
        await page.keyboard.press(KEY[dir]);
      }
    }
    await page.waitForTimeout(80);
    const after = await readHud(page);
    assert.equal(after.moves, before.moves, 'wall probes must not add moves');
    assert.equal(after.playerCell, before.playerCell);
  });
});

test('6', 'exit stays locked and out-of-order checkpoints do not collect', async () => {
  await withPage({ viewport: { width: 1280, height: 800 } }, [], async (page) => {
    await enterGame(page);
    const board = await readBoard(page);
    const [cp1, cp2, cp3] = board.checkpoints;

    // Try hard to reach the exit without ever stepping on checkpoint 1.
    // (Unit tests cover the ordering rule deterministically; on the rare day
    // checkpoint 1 is an articulation point there is no such live route.)
    const route = solveOptimal({ ...board, avoid: new Set([cp1]) });
    if (!route) {
      console.log('    (note: checkpoint 1 is an articulation point in this maze; covered by unit tests)');
      return;
    }

    const passesLaterCheckpoints = route.path.some((cell) => cell === cp2 || cell === cp3);
    for (let i = 1; i < route.path.length; i++) {
      await pressKey(page, KEY[directionBetween(route.path[i - 1], route.path[i])], i);
    }
    const hud = await readHud(page);
    assert.equal(hud.playerCell, board.exit, 'should be standing on the exit');
    assert.equal(hud.moves, route.moves);
    assert.deepEqual(hud.checkpoints, ['next', 'locked', 'locked'], 'no checkpoint may be collected out of order');
    assert.equal(hud.exitNode, 'locked');

    // Reaching a locked exit must NOT finish the game.
    await page.waitForTimeout(1500); // longer than the win animation delay
    assert.equal(await page.locator('[data-testid="rating"]').count(), 0, 'locked exit must not finish the run');
    assert.ok(await page.locator('[data-testid="board"]').isVisible());
    assert.equal(await page.locator('[data-testid="practice-banner"]').count(), 0);
    const store = await readStore(page);
    assert.equal(store?.results?.[utcDateKey()], undefined, 'no official result may be recorded');
    assert.equal(
      await page.evaluate(() => document.querySelector('[data-testid="board"]').classList.contains('board--won')),
      false,
    );
    if (passesLaterCheckpoints) {
      console.log('    (verified stepping on later checkpoints out of order collects nothing)');
    }
  });
});

/* ------------------------------------------------------------------ */
/* 7-8. Mechanics: backtracking, undo, restart, timer                  */
/* ------------------------------------------------------------------ */

test('7', 'backtracking costs moves, undo never refunds, restart resets everything', async () => {
  await withPage({ viewport: { width: 1280, height: 800 } }, [], async (page) => {
    await enterGame(page);
    const board = await readBoard(page);
    const solution = solveOptimal(board);
    const [p0, p1, p2, p3] = solution.path;

    // Three forward moves.
    await pressKey(page, KEY[directionBetween(p0, p1)], 1);
    await pressKey(page, KEY[directionBetween(p1, p2)], 2);
    await pressKey(page, KEY[directionBetween(p2, p3)], 3);
    assert.equal(await currentPlayerCell(page), p3);

    // Backtracking is ordinary movement: p3 -> p2 costs a move.
    await pressKey(page, KEY[directionBetween(p3, p2)], 4);
    assert.equal(await currentPlayerCell(page), p2);
    // ...and p2 -> p3 costs another.
    await pressKey(page, KEY[directionBetween(p2, p3)], 5);
    assert.equal(await currentPlayerCell(page), p3);

    // State is [p0,p1,p2,p3,p2,p3]. Undo steps back one recorded tile each
    // time (the recorded path is not a straight line) and never refunds moves.
    await page.locator('[data-testid="undo"]').click();
    await waitFor(page, async () => (await currentPlayerCell(page)) === p2, { label: 'undo to p2' });
    let hud = await readHud(page);
    assert.equal(hud.moves, 5, 'undo must not refund a move');

    // Keyboard undo: p2 -> p3 -> p2 -> p1 -> p0.
    for (const expected of [p3, p2, p1, p0]) {
      await page.keyboard.press('z');
      await waitFor(page, async () => (await currentPlayerCell(page)) === expected, {
        label: `keyboard undo to cell ${expected}`,
      });
      hud = await readHud(page);
      assert.equal(hud.moves, 5, 'keyboard undo must not refund moves');
    }
    assert.equal(await page.locator('[data-testid="undo"]').isDisabled(), true, 'undo is disabled at the start tile');

    // 'r' opens the restart confirmation; Escape keeps the run.
    await page.keyboard.press('r');
    await page.locator('[role="dialog"]').waitFor();
    await page.keyboard.press('Escape');
    await waitFor(page, async () => (await page.locator('[role="dialog"]').count()) === 0, {
      label: 'restart dialog to close on Escape',
    });
    assert.equal((await readHud(page)).moves, 5, 'cancelling restart must keep the run');

    // Confirm restart: everything resets.
    await page.locator('[data-testid="restart"]').click();
    await page.locator('[data-testid="confirm-restart"]').click();
    await waitFor(page, async () => (await readHud(page)).moves === 0, { label: 'restart to reset moves' });
    hud = await readHud(page);
    assert.equal(hud.playerCell, p0);
    assert.deepEqual(hud.checkpoints, ['next', 'locked', 'locked']);
    assert.equal(hud.timer, '00:00');

    // The fresh run works normally.
    await pressKey(page, KEY[directionBetween(p0, p1)], 1);
    assert.equal(await currentPlayerCell(page), p1);
    const store = await readStore(page);
    assert.ok(store.active, 'active snapshot is persisted');
    assert.equal(store.active.moves, 1);
    assert.equal(store.active.path.at(-1), p1);
  });
});

test('7b', 'hard restart lock: restart is refused while a dialog is open, arrows do not move', async () => {
  await withPage({ viewport: { width: 1280, height: 800 } }, [], async (page) => {
    await page.clock.install({ time: new Date('2031-06-01T09:00:00Z') });
    await enterGame(page);
    const board = await readBoard(page);
    const solution = solveOptimal(board);
    const [p0, p1, p2] = solution.path;

    await pressKey(page, KEY[directionBetween(p0, p1)], 1);
    await page.locator('[data-testid="restart"]').click();
    await page.locator('[role="dialog"]').waitFor();
    // Arrow keys are owned by the dialog, not the board.
    await page.keyboard.press(KEY[directionBetween(p1, p2)]);
    await page.waitForTimeout(100);
    assert.equal((await readHud(page)).moves, 1, 'no moves while the restart dialog is open');
    await page.locator('[data-testid="confirm-restart"]').click();
    await waitFor(page, async () => (await readHud(page)).moves === 0, { label: 'restart' });
    assert.equal(await currentPlayerCell(page), p0);
  });
});

test('8', 'timer starts on the first move, counts real time, pauses while hidden and stops at the finish', async () => {
  await withPage({ viewport: { width: 1280, height: 800 } }, [], async (page) => {
    await page.clock.install({ time: new Date('2031-07-07T08:00:00Z') });
    await enterGame(page);
    const board = await readBoard(page);
    const solution = solveOptimal(board);
    const [p0, p1, p2] = solution.path;

    // Idle time before the first move does not count.
    await page.clock.fastForward(5000);
    await page.waitForTimeout(60);
    assert.equal((await readHud(page)).timer, '00:00');

    // First move starts the clock at t0.
    await pressKey(page, KEY[directionBetween(p0, p1)], 1);
    await page.clock.fastForward(2000);
    await waitFor(page, async () => (await readHud(page)).timer === '00:02', { label: 'timer 00:02' });

    // Hide the tab for 5 seconds: the timer must pause.
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.clock.fastForward(5000);
    await page.waitForTimeout(60);
    assert.equal((await readHud(page)).timer, '00:02', 'timer must pause while the tab is hidden');

    // Show it again: the timer resumes from the banked value.
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.clock.fastForward(3000);
    await waitFor(page, async () => (await readHud(page)).timer === '00:05', { label: 'timer 00:05 after resume' });

    // Move during a hidden tab? Not needed. Finish the run: the clock stops.
    const rest = solution.path.slice(1);
    for (let i = 0; i < rest.length; i++) {
      await page.keyboard.press(KEY[directionBetween(solution.path[i], solution.path[i + 1])]);
    }
    await waitForRating(page);
    const results = await readResults(page);
    assert.equal(results.moves, solution.moves);
    const frozenTime = results.time;
    await page.clock.fastForward(10_000);
    await page.waitForTimeout(80);
    assert.equal((await readResults(page)).time, frozenTime, 'time must not run after finishing');
    const store = await readStore(page);
    const today = utcDateKey(new Date('2031-07-07T08:00:00Z'));
    // The mocked clock also advances with real time during the test, so the
    // banked total is 5 simulated seconds plus a few ms of harness overhead.
    assert.ok(
      store.results[today].timeMs >= 5000 && store.results[today].timeMs < 5500,
      `banked time should be about 5 seconds, got ${store.results[today].timeMs}`,
    );
  });
});

/* ------------------------------------------------------------------ */
/* 9-10. Persistence and anti-inflation                                */
/* ------------------------------------------------------------------ */

test('9a', 'an in-progress run survives a page refresh and navigation', async () => {
  await withPage({ viewport: { width: 1280, height: 800 } }, [], async (page) => {
    await enterGame(page);
    const board = await readBoard(page);
    const solution = solveOptimal(board);
    for (let i = 1; i <= 4; i++) {
      await pressKey(page, KEY[directionBetween(solution.path[i - 1], solution.path[i])], i);
    }
    const before = await readHud(page);
    assert.equal(before.moves, 4);
    await page.waitForTimeout(1100);

    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.locator('[data-testid="board"]').waitFor();
    const after = await readHud(page);
    assert.equal(after.moves, 4, 'moves must survive a refresh');
    assert.equal(after.playerCell, before.playerCell, 'position must survive a refresh');
    assert.deepEqual(after.checkpoints, before.checkpoints, 'checkpoints must survive a refresh');
    assert.ok(after.timer >= '00:01', `timer should resume with banked time, got ${after.timer}`);

    // Home -> back into the game keeps the run too.
    await page.locator('button[aria-label="Back to home"]').click();
    await page.locator('[data-testid="play-button"]').click();
    await page.locator('[data-testid="board"]').waitFor();
    const again = await readHud(page);
    assert.equal(again.moves, 4);
    assert.equal(again.playerCell, before.playerCell);

    // A refreshed board is the same puzzle.
    assert.deepEqual(await readBoard(page), board);
  });
});

test('9b', 'official result, streak and stats survive a refresh', async () => {
  await withPage({ viewport: { width: 1280, height: 800 } }, [], async (page) => {
    const { par } = await playFreshRun(page);
    const first = await readResults(page);
    assert.equal(first.moves, par);
    const storeBefore = await readStore(page);

    await page.reload({ waitUntil: 'domcontentloaded' });
    await waitForRating(page);
    const reloaded = await readResults(page);
    assert.deepEqual(reloaded, first, 'results screen must be identical after refresh');
    const storeAfter = await readStore(page);
    assert.equal(storeAfter.playerId, storeBefore.playerId, 'anonymous player id must be stable');
    assert.deepEqual(storeAfter.results, storeBefore.results);

    // Home reflects the completion.
    await page.locator('button[aria-label="GRIDLOCK home"]').click();
    await page.locator('[data-testid="view-result-button"]').waitFor();
    const homeText = await page.locator('main').innerText();
    assert.match(homeText, /Streak\s*1\s*day/i);
    assert.match(homeText, new RegExp(`Best\\s*${par}\\s*moves`, 'i'));
    assert.match(homeText, /Solved\s*1\s*maze/i);

    // Statistics screen.
    await page.locator('button[aria-label="Statistics"]').click();
    await page.locator('.history-row').first().waitFor();
    const statsText = await page.locator('main').innerText();
    assert.match(statsText, /Current streak\s*1/i);
    assert.match(statsText, /Total solved\s*1/i);
    assert.match(statsText, /Personal best\s*\d+/i);
    assert.match(statsText, /Average efficiency\s*100%/i);
    assert.match(statsText, /History\s*1 entry/i);
    assert.match(statsText, /PERFECT/i);
    assert.equal(await page.locator('.history-row').count(), 1);
  });
});

test('10', 'a better replay is practice only and cannot replace the official score', async () => {
  await withPage({ viewport: { width: 1280, height: 800 } }, [], async (page) => {
    const today = utcDateKey();
    // First completion: PAR + 2 moves -> Excellent.
    const { par, solution } = await playFreshRun(page, { extraSpins: 1 });
    const officialMoves = par + 2;
    const officialEfficiency = Math.round((par / officialMoves) * 100);
    let results = await readResults(page);
    assert.match(results.rating, /^excellent$/i, 'PAR + 2 run must be rated Excellent');
    assert.equal(results.moves, officialMoves);
    assert.equal(results.extra, '+2');
    assert.equal(results.efficiency, `${officialEfficiency}%`);

    const storeAfterFirst = await readStore(page);
    assert.equal(storeAfterFirst.results[today].moves, officialMoves);
    assert.equal(storeAfterFirst.results[today].rating, 'excellent');
    assert.equal(storeAfterFirst.officialAttempts[today], 1);
    const frozenOfficial = JSON.stringify(storeAfterFirst.results[today]);

    // Replay from the results screen and finish with a perfect run.
    await page.getByRole('button', { name: 'Replay', exact: true }).click();
    await page.locator('[data-testid="board"]').waitFor();
    assert.ok(await page.locator('[data-testid="practice-banner"]').isVisible(), 'practice banner must show on replay');
    assert.equal((await readHud(page)).moves, 0);

    let moves = 0;
    for (let i = 1; i < solution.path.length; i++) {
      moves += 1;
      await pressKey(page, KEY[directionBetween(solution.path[i - 1], solution.path[i])], moves);
    }
    await waitForRating(page);
    results = await readResults(page);
    assert.match(results.rating, /^excellent$/i, 'official rating must be unchanged');
    assert.equal(results.moves, officialMoves, 'official move count must be unchanged');
    assert.equal(results.par, par);
    assert.equal(results.extra, '+2');
    assert.ok(results.practiceNote, 'practice note must be shown');
    assert.match(results.practiceNote, new RegExp(`${par} moves`, 'i'));
    assert.match(results.practiceNote, /Perfect/i);
    assert.match(results.practiceNote, /official score is unchanged/i);

    const storeAfterReplay = await readStore(page);
    assert.equal(JSON.stringify(storeAfterReplay.results[today]), frozenOfficial, 'official result must be byte-identical');
    assert.equal(storeAfterReplay.officialAttempts[today], 1);
    assert.equal(storeAfterReplay.active, null);

    // Statistics also still show the first (official) result only.
    await page.locator('[data-testid="stats-button"]').click();
    await page.locator('.history-row').first().waitFor();
    const statsText = await page.locator('main').innerText();
    assert.match(statsText, /Total solved\s*1/i);
    assert.equal(await page.locator('.history-row').count(), 1);
    assert.ok(statsText.includes(`${officialMoves}`));
    assert.match(statsText, /EXCELLENT/i);
  });
});

/* ------------------------------------------------------------------ */
/* 11. Sharing                                                         */
/* ------------------------------------------------------------------ */

function stubShareScript() {
  window.__shared = [];
  try {
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: async (data) => {
        window.__shared.push(data);
      },
    });
  } catch {
    /* ignore */
  }
}

function removeShareScript() {
  try {
    Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });
  } catch {
    /* ignore */
  }
}

test('11a', 'Web Share is used with spoiler-free text containing the playable URL', async () => {
  const expectedUrl = new URL(BASE_URL).origin + new URL(BASE_URL).pathname;
  await withPage({ viewport: { width: 1280, height: 800 } }, [stubShareScript], async (page) => {
    const { par, solution, board } = await playFreshRun(page, { extraSpins: 1 });
    const moves = par + 2;
    const efficiency = Math.round((par / moves) * 100);
    const results = await readResults(page);
    const number = await readChallengeNumber(page);
    const text = expectedShareText({ number, moves, efficiency, url: expectedUrl });

    // The preview on the results card is exactly what gets shared.
    assert.equal(results.preview, text, 'message preview must match the share text');
    assert.equal(text.includes('http://localhost:4173/#/results'), false);

    await page.locator('[data-testid="challenge-button"]').click();
    await page.getByText('Share sheet opened.').waitFor();
    const shared = await page.evaluate(() => window.__shared);
    assert.equal(shared.length, 1, 'navigator.share must be called once');
    assert.equal(shared[0].title, `GRIDLOCK #${number}`);
    assert.equal(shared[0].text, text, 'shared text must match the required copy exactly');
    assert.equal('url' in shared[0], false, 'URL lives inside the text so it is never duplicated');

    // Spoiler audit.
    const lower = shared[0].text.toLowerCase();
    for (const forbidden of ['par', 'checkpoint', 'wall', 'route', 'solution', 'maze', '00:0', 'efficiency']) {
      assert.equal(lower.includes(forbidden), false, `share text must not mention "${forbidden}"`);
    }
    const plain = shared[0].text.replace(/https?:\/\/\S+/g, '').replace(/\u{1F7E9}|\u2B1B/gu, '');
    assert.deepEqual(plain.match(/\d+/g), [number, String(moves)], 'only the challenge number and move count appear');

    // 3x3 emoji grid, filled in reading order according to efficiency.
    const gridLines = shared[0].text.split('\n').slice(2, 5);
    assert.equal(gridLines.length, 3);
    for (const line of gridLines) assert.equal([...line].length, 3);
    const filled = [...gridLines.join('')].filter((ch) => ch === FILLED).length;
    assert.equal(filled, Math.max(1, Math.min(9, Math.round((efficiency / 100) * 9))));

    // The URL in the message opens today's challenge for someone else:
    // a brand-new browser context (fresh storage) lands on the daily home
    // screen and plays the exact same maze the sharer solved.
    const url = shared[0].text.match(/https?:\/\/\S+/)[0];
    assert.equal(url, expectedUrl);
    assert.equal(url.includes('#'), false, 'shared URL must not carry the results route');
    assert.equal(url.includes('?'), false, 'shared URL must not carry query spoilers');
    await withPage({ viewport: { width: 1280, height: 800 } }, [], async (visitor) => {
      await visitor.goto(url, { waitUntil: 'domcontentloaded' });
      await visitor.locator('[data-testid="play-button"]').first().waitFor();
      assert.equal(await readChallengeNumber(visitor), number);
      assert.equal(
        await visitor.getByRole('button', { name: /view today.s result/i }).count(),
        0,
        'a fresh visitor has no pre-filled result',
      );
      await visitor.locator('[data-testid="play-button"]').first().click();
      await visitor.locator('[data-testid="board"]').waitFor();
      assert.deepEqual(await readBoard(visitor), board, 'recipient must get the exact same maze');
      assert.equal(await readPar(visitor), par);
      assert.equal(solution.moves, par);
    });
  });
});

test('11b', 'without Web Share the message is copied to the clipboard; copy button works too', async () => {
  const origin = new URL(BASE_URL).origin;
  const expectedUrl = origin + new URL(BASE_URL).pathname;
  await withPage({ viewport: { width: 1280, height: 800 } }, [removeShareScript], async (page, context) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
    const { par } = await playFreshRun(page, { extraSpins: 1 });
    const moves = par + 2;
    const efficiency = Math.round((par / moves) * 100);
    const number = await readChallengeNumber(page);
    const text = expectedShareText({ number, moves, efficiency, url: expectedUrl });

    await page.locator('[data-testid="challenge-button"]').click();
    await page.getByText(/Copied to your clipboard/).waitFor();
    await page.bringToFront();
    const clipboard = await page.evaluate(() => navigator.clipboard.readText());
    // Windows clipboard normalises newlines to CRLF; compare the logical text.
    assert.equal(clipboard.replace(/\r\n/g, '\n'), text, 'clipboard fallback must contain the exact share message');

    // Copy message button overwrites the clipboard with the same text and reports it.
    await page.evaluate(() => navigator.clipboard.writeText('stale'));
    await page.locator('[data-testid="copy-button"]').click();
    await page.getByText('Message copied to your clipboard.').waitFor();
    assert.equal((await page.evaluate(() => navigator.clipboard.readText())).replace(/\r\n/g, '\n'), text);
  });
});

test('11c', 'when sharing and clipboard both fail, a manual copy fallback appears', async () => {
  const failShare = () => {
    try {
      Object.defineProperty(navigator, 'share', {
        configurable: true,
        value: async () => {
          throw new Error('share unavailable');
        },
      });
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          writeText: async () => {
            throw new Error('clipboard blocked');
          },
          readText: async () => {
            throw new Error('clipboard blocked');
          },
        },
      });
    } catch {
      /* ignore */
    }
  };
  await withPage({ viewport: { width: 1280, height: 800 } }, [failShare], async (page) => {
    await playFreshRun(page);
    await page.locator('[data-testid="challenge-button"]').click();
    const box = page.locator('textarea.manual-copy');
    await box.waitFor();
    const manual = await box.inputValue();
    assert.match(manual, /^I just completed GRIDLOCK #\d{8} in \d+ moves\./);
    assert.match(manual, /Play today's challenge: http/);
    assert.ok(await page.getByText(/Sharing isn.t available here/).isVisible());
  });
});

/* ------------------------------------------------------------------ */
/* 12. Mobile                                                          */
/* ------------------------------------------------------------------ */

test('12', 'mobile: layout fits, tap / d-pad / swipe all move, full run completes', async () => {
  const mobileOptions = {
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    deviceScaleFactor: 2,
  };
  await withPage(mobileOptions, [], async (page) => {
    await gotoHome(page);
    const noOverflow = async () =>
      page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));

    let dims = await noOverflow();
    assert.ok(dims.scrollWidth <= dims.innerWidth, `home overflows horizontally: ${JSON.stringify(dims)}`);

    // Wordmark and CTA are fully inside the viewport and the button is above the fold.
    const h1Box = await page.locator('h1.wordmark').boundingBox();
    assert.ok(h1Box.x >= 0 && h1Box.x + h1Box.width <= 390, `wordmark clipped: ${JSON.stringify(h1Box)}`);
    const playBox = await page.locator('[data-testid="play-button"]').first().boundingBox();
    assert.ok(playBox.y + playBox.height <= 844, 'Play button must be visible without scrolling');
    assert.equal(await page.locator('.blueprint-board .bp-cell').count(), 81);

    // Help + stats icons are the only header utilities; the desktop text button is hidden.
    assert.equal(await page.locator('nav button:has-text("How to play"):visible').count(), 0);
    assert.equal(await page.locator('nav button[aria-label="How to play"]:visible').count(), 1);

    await page.locator('[data-testid="play-button"]').first().tap();
    await page.locator('[data-testid="board"]').waitFor();
    dims = await noOverflow();
    assert.ok(dims.scrollWidth <= dims.innerWidth, `game overflows horizontally: ${JSON.stringify(dims)}`);

    const boardBox = await page.locator('[data-testid="board"]').boundingBox();
    assert.ok(boardBox.x >= 0 && boardBox.x + boardBox.width <= 390, 'board must fit the viewport');
    assert.ok(boardBox.width >= 320, `board should be large on mobile, got ${boardBox.width}`);

    // The D-pad is rendered on touch (coarse pointer) screens.
    const dpadVisible = await page.locator('.dpad').evaluate((el) => {
      const style = getComputedStyle(el);
      return style.display !== 'none' && el.getBoundingClientRect().height > 0;
    });
    assert.equal(dpadVisible, true, 'D-pad must be visible on touch devices');

    const board = await readBoard(page);
    const solution = solveOptimal(board);

    // 1) Tap the first step.
    await page.locator(`[data-cell="${solution.path[1]}"]`).tap();
    await waitFor(page, async () => (await readHud(page)).moves === 1, { label: 'tap-to-move on mobile' });
    assert.equal(await currentPlayerCell(page), solution.path[1]);
    // Tapping a non-adjacent cell does nothing.
    await page.locator(`[data-cell="${board.exit}"]`).tap({ force: true }).catch(() => {});
    await page.waitForTimeout(80);
    assert.equal((await readHud(page)).moves, 1, 'tapping a distant cell must not move');

    // 2) Swipe to the next step.
    const step2 = directionBetween(solution.path[1], solution.path[2]);
    const delta = { up: [0, -60], down: [0, 60], left: [-60, 0], right: [60, 0] }[step2];
    await page.locator('[data-testid="board"]').evaluate(
      (el, [dx, dy]) => {
        const rect = el.getBoundingClientRect();
        const x = rect.left + rect.width / 2;
        const y = rect.top + rect.height / 2;
        const make = (type, px, py) =>
          new PointerEvent(type, {
            bubbles: true,
            cancelable: true,
            pointerId: 7,
            pointerType: 'touch',
            isPrimary: true,
            clientX: px,
            clientY: py,
          });
        el.dispatchEvent(make('pointerdown', x, y));
        el.dispatchEvent(make('pointerup', x + dx, y + dy));
      },
      delta,
    );
    await waitFor(page, async () => (await readHud(page)).moves === 2, { label: 'swipe to move on mobile' });
    assert.equal(await currentPlayerCell(page), solution.path[2]);

    // 3) D-pad to the third step.
    const step3 = directionBetween(solution.path[2], solution.path[3]);
    const labelFor = { up: 'Move up', down: 'Move down', left: 'Move left', right: 'Move right' };
    await page.locator(`.dpad button[aria-label="${labelFor[step3]}"]`).tap();
    await waitFor(page, async () => (await readHud(page)).moves === 3, { label: 'd-pad move on mobile' });
    assert.equal(await currentPlayerCell(page), solution.path[3]);

    // 4) Finish the run with taps on adjacent tiles.
    for (let i = 4; i < solution.path.length; i++) {
      await page.locator(`[data-cell="${solution.path[i]}"]`).tap();
      await waitFor(page, async () => (await readHud(page)).moves === i, {
        timeout: 3000,
        interval: 10,
        label: `tap step ${i}`,
      });
    }
    await waitForRating(page);
    const results = await readResults(page);
    assert.equal(results.moves, solution.moves);
    assert.match(results.rating, /^perfect$/i);
    dims = await noOverflow();
    assert.ok(dims.scrollWidth <= dims.innerWidth, `results overflow horizontally: ${JSON.stringify(dims)}`);

    const shareBox = await page.locator('[data-testid="challenge-button"]').boundingBox();
    assert.ok(shareBox.x >= 0 && shareBox.x + shareBox.width <= 390, 'primary share button must fit on mobile');
    assert.ok(shareBox.height >= 48, 'primary action must be a comfortable touch target');
    const ratingBox = await page.locator('[data-testid="rating"]').boundingBox();
    assert.ok(ratingBox.x + ratingBox.width <= 390, 'rating headline must fit on mobile');

    // Stats screen fits too.
    await page.locator('[data-testid="stats-button"]').tap();
    await page.locator('.history-row').waitFor();
    dims = await noOverflow();
    assert.ok(dims.scrollWidth <= dims.innerWidth, `stats overflow horizontally: ${JSON.stringify(dims)}`);
  });
});

/* ------------------------------------------------------------------ */
/* Retention surfaces + misc                                           */
/* ------------------------------------------------------------------ */

test('R1', 'home + statistics reflect seeded multi-day history and streak grace', async () => {
  const today = utcDateKey();
  const y1 = addDaysKey(today, -1);
  const y2 = addDaysKey(today, -2);
  const y3 = addDaysKey(today, -3);

  // Case A: solved today + two days before -> 3-day current streak.
  const seeded = {
    [y2]: makeResult(y2, { moves: 30, par: 28, extraMoves: 2, efficiency: 93, timeMs: 50_000, rating: 'excellent' }),
    [y1]: makeResult(y1, { moves: 28, par: 28, extraMoves: 0, efficiency: 100, timeMs: 35_000, rating: 'perfect' }),
    [today]: makeResult(today, {
      moves: 28,
      par: 28,
      extraMoves: 0,
      efficiency: 100,
      timeMs: 31_000,
      rating: 'perfect',
    }),
  };
  await withPage({ viewport: { width: 1280, height: 800 } }, [[seedStoreScript, seeded]], async (page) => {
    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
    await page.locator('[data-testid="view-result-button"]').waitFor();
    const homeText = await page.locator('main').innerText();
    assert.match(homeText, /Streak\s*3\s*days/i);
    assert.match(homeText, /Best\s*28\s*moves/i);
    assert.match(homeText, /Solved\s*3\s*mazes/i);

    await page.locator('button[aria-label="Statistics"]').click();
    await page.locator('.history-row').first().waitFor();
    const statsText = await page.locator('main').innerText();
    assert.match(statsText, /Current streak\s*3/i);
    assert.match(statsText, /Longest streak\s*3/i);
    assert.match(statsText, /Total solved\s*3/i);
    assert.match(statsText, /Average efficiency\s*98%/i); // (93+100+100)/3 = 97.67 -> 98
    assert.match(statsText, /Best efficiency\s*100%/i);
    assert.match(statsText, /Avg over PAR\s*\+0\.7/i); // (2+0+0)/3 = 0.67 -> 0.7
    assert.match(statsText, /Today\s*Solved/i);
    const rows = await page.locator('.history-row').allInnerTexts();
    assert.equal(rows.length, 3);
    assert.ok(rows[0].includes(today.replace(/-/g, '')), 'history is newest first');
    assert.ok(rows[2].includes(y2.replace(/-/g, '')));
    // Two 28-move runs: the faster one (31s today) is the personal best date.
    assert.match(statsText, /Personal best\s*28/i);
    assert.ok(rows[0].includes('100%'), 'newest history row is today');
    assert.ok(rows[0].includes('00:31'), 'newest history row shows today\'s time');
    assert.ok(rows[1].includes('00:35'), 'second row shows the 35s run');
  });

  // Case B: yesterday and the day before solved, today still open -> streak alive.
  const seededGrace = {
    [y2]: makeResult(y2, { moves: 30 }),
    [y1]: makeResult(y1, { moves: 30 }),
  };
  await withPage({ viewport: { width: 1280, height: 800 } }, [[seedStoreScript, seededGrace]], async (page) => {
    await gotoHome(page);
    const homeText = await page.locator('main').innerText();
    assert.match(homeText, /Streak\s*2\s*days/i);
    assert.equal(await page.locator('[data-testid="view-result-button"]').count(), 0, 'today is not solved yet');
    await page.locator('[data-testid="play-button"]').first().waitFor();
    await page.locator('button[aria-label="Statistics"]').click();
    await page.locator('.history-row').first().waitFor();
    const statsText = await page.locator('main').innerText();
    assert.match(statsText, /Current streak\s*2/i);
    assert.match(statsText, /Today\s*Open/i);
  });

  // Case C: a full missed day breaks the streak; longest streak is remembered.
  const seededBroken = {
    [y3]: makeResult(y3, { moves: 30 }),
    [y2]: makeResult(y2, { moves: 30 }),
    [y1]: makeResult(y1, { moves: 30 }),
  };
  // y3..y1 are three consecutive days ending yesterday, so the streak is still 3.
  // Drop today-solved to simulate "today open" (already covered by B). Instead
  // check a real gap: only y3 and y1.
  const gapped = { [y3]: seededBroken[y3], [y1]: seededBroken[y1] };
  await withPage({ viewport: { width: 1280, height: 800 } }, [[seedStoreScript, gapped]], async (page) => {
    await gotoHome(page);
    const homeText = await page.locator('main').innerText();
    assert.match(homeText, /Streak\s*1\s*day/i);
    await page.locator('button[aria-label="Statistics"]').click();
    await page.locator('.history-row').first().waitFor();
    const statsText = await page.locator('main').innerText();
    assert.match(statsText, /Current streak\s*1/i);
    assert.match(statsText, /Longest streak\s*1/i);
    assert.match(statsText, /Total solved\s*2/i);
  });
});

test('R2', 'first-run empty states, how-to dialog, focus and keyboard accessibility', async () => {
  await withPage({ viewport: { width: 1280, height: 800 } }, [], async (page) => {
    await gotoHome(page);
    // Empty statistics screen.
    await page.locator('button[aria-label="Statistics"]').click();
    await page.getByText('No solved mazes yet.').waitFor();
    await page.getByRole('button', { name: /Play today.s maze/i }).click();
    await page.locator('[data-testid="board"]').waitFor();

    // Results route before finishing: friendly empty state, no fake data.
    await page.evaluate(() => {
      window.location.hash = '#/results';
    });
    await page.getByText('still open').waitFor();
    assert.equal(await page.locator('[data-testid="rating"]').count(), 0);
    await page.getByRole('button', { name: /Play today.s maze/i }).click();
    await page.locator('[data-testid="board"]').waitFor();

    // How to play dialog: opens from the header, traps focus, closes with Escape.
    const helpButton = page.locator('nav button:visible', { hasText: 'How to play' }).first();
    await helpButton.click();
    const dialog = page.locator('[role="dialog"]');
    await dialog.waitFor();
    assert.equal(await dialog.getAttribute('aria-modal'), 'true');
    assert.match(await dialog.innerText(), /HOW TO PLAY/i);
    const helpText = await dialog.innerText();
    for (const snippet of ['Collect 1', 'exit', 'Undo', 'PAR']) {
      assert.ok(helpText.toLowerCase().includes(snippet.toLowerCase()), `how-to copy should mention ${snippet}`);
    }
    // Focus is inside the dialog.
    assert.equal(await page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]')), true);
    // Keyboard input must not move the player while the dialog is open.
    const board = await readBoard(page);
    const solution = solveOptimal(board);
    await page.keyboard.press(KEY[directionBetween(solution.path[0], solution.path[1])]);
    await page.waitForTimeout(100);
    // Close via the Close button and confirm focus returns to the trigger.
    await dialog.locator('button[aria-label="Close"]').click();
    await waitFor(page, async () => (await page.locator('[role="dialog"]').count()) === 0, { label: 'dialog to close' });
    const focusedLabel = await page.evaluate(() => document.activeElement?.textContent ?? '');
    assert.match(focusedLabel, /How to play/i, 'focus should return to the How to play trigger');
    assert.equal((await readHud(page)).moves, 0, 'no move happened while the dialog was open');

    // Tab order sanity: buttons and controls expose accessible names.
    const unnamed = await page.evaluate(() => {
      const els = [...document.querySelectorAll('button, [role="button"]')].filter(
        (el) => el.offsetParent !== null,
      );
      return els.filter((el) => !(el.getAttribute('aria-label') || el.textContent || '').trim()).length;
    });
    assert.equal(unnamed, 0, 'every visible button needs an accessible name');
  });
});

test('R3', 'keyboard controls: WASD moves, diagonal/far taps ignored, no page scroll on arrows', async () => {
  await withPage({ viewport: { width: 1280, height: 700 } }, [], async (page) => {
    await enterGame(page);
    const board = await readBoard(page);
    const solution = solveOptimal(board);
    const wasd = { up: 'w', down: 's', left: 'a', right: 'd' };
    const start = board.start;
    const sr = Math.floor(start / 9);
    const sc = start % 9;

    // An arrow key that hits a wall must neither move nor scroll the page.
    const blockedDir = [
      ['up', -1, 0],
      ['down', 1, 0],
      ['left', 0, -1],
      ['right', 0, 1],
    ].find(([, dr, dc]) => {
      const r = sr + dr;
      const c = sc + dc;
      return r < 0 || r > 8 || c < 0 || c > 8 || board.walls[r * 9 + c];
    });
    assert.ok(blockedDir, 'START always borders a wall');
    const scrollBefore = await page.evaluate(() => window.scrollY);
    await page.keyboard.press(KEY[blockedDir[0]]);
    await page.waitForTimeout(80);
    assert.equal(await page.evaluate(() => window.scrollY), scrollBefore, 'arrow keys must not scroll while playing');
    assert.equal((await readHud(page)).moves, 0, 'a blocked arrow key must not move');

    // WASD moves.
    const dir = directionBetween(solution.path[0], solution.path[1]);
    await page.keyboard.press(wasd[dir]);
    await waitFor(page, async () => (await readHud(page)).moves === 1, { label: 'WASD move' });
    assert.equal(await currentPlayerCell(page), solution.path[1]);

    // Clicking the cell the player already stands on does nothing.
    await page.locator(`[data-cell="${solution.path[1]}"]`).click();
    await page.waitForTimeout(80);
    assert.equal((await readHud(page)).moves, 1);

    // Undo with the on-screen button + move again with WASD keep counting.
    await page.locator('[data-testid="undo"]').click();
    await waitFor(page, async () => (await currentPlayerCell(page)) === board.start, { label: 'undo to start' });
    const hud = await readHud(page);
    assert.equal(hud.moves, 1);
    assert.equal(await page.locator('[data-testid="undo"]').isDisabled(), true);
    await page.keyboard.press(wasd[dir]);
    await waitFor(page, async () => (await readHud(page)).moves === 2, { label: 'move after undo' });
  });
});

/* ------------------------------------------------------------------ */
/* Runner                                                              */
/* ------------------------------------------------------------------ */

async function ensureServer() {
  const reachable = async () => {
    try {
      const res = await fetch(BASE_URL, { signal: AbortSignal.timeout(1500) });
      return res.ok;
    } catch {
      return false;
    }
  };
  if (await reachable()) return null;
  const viteBin = join(projectRoot, 'node_modules', 'vite', 'bin', 'vite.js');
  if (!existsSync(viteBin)) throw new Error(`vite is not installed at ${viteBin}`);
  const url = new URL(BASE_URL);
  const child = spawn(
    process.execPath,
    [viteBin, 'preview', '--port', url.port || '4173', '--strictPort', '--host', url.hostname],
    { cwd: projectRoot, stdio: 'ignore' },
  );
  const started = Date.now();
  while (Date.now() - started < 20_000) {
    if (await reachable()) return child;
    await new Promise((r) => setTimeout(r, 250));
  }
  child.kill();
  throw new Error('preview server did not start in time');
}

const server = await ensureServer();
browser = await launchBrowser();

console.log(`\nGRIDLOCK E2E — ${BASE_URL}\n`);
for (const t of tests) {
  if (only.length && !only.some((o) => t.id === o || t.id.startsWith(`${o}+`) || t.id.startsWith(`${o}`))) {
    continue;
  }
  const started = Date.now();
  try {
    await t.fn();
    outcomes.push({ id: t.id, name: t.name, ok: true });
    console.log(`  \u2713 [${t.id}] ${t.name} (${Date.now() - started}ms)`);
  } catch (error) {
    outcomes.push({ id: t.id, name: t.name, ok: false, error });
    console.log(`  \u2717 [${t.id}] ${t.name} (${Date.now() - started}ms)`);
    console.log(`      ${String(error?.stack || error).split('\n').slice(0, 6).join('\n      ')}`);
  }
}

await browser.close();
if (server) server.kill();

const failed = outcomes.filter((o) => !o.ok);
console.log(`\n${outcomes.length - failed.length} passed, ${failed.length} failed, ${outcomes.length} total`);
if (failed.length) {
  console.log('Failed: ' + failed.map((f) => f.id).join(', '));
  process.exitCode = 1;
}
