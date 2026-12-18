import { beforeEach, describe, expect, it } from 'vitest';
import {
  DIFFICULTY,
  MAX_GENERATION_ATTEMPTS,
  clearPuzzleCache,
  generateCandidate,
  generateFallbackPuzzle,
  generatePuzzleForDateKey,
  generatePuzzleWithReport,
} from './puzzle';
import { addDays } from './seed';
import { solveOptimal } from './solver';
import type { Puzzle } from './types';
import { validatePuzzle, validateRoute } from './validate';

/** Locked reference puzzle for 2026-12-17 (generator version 1). */
const GOLDEN_2026_12_17: Puzzle = {
  version: 'gridlock-v1',
  generatorVersion: 1,
  dateKey: '2026-12-17',
  challengeNumber: '20261217',
  seed: 1399491460,
  generator: 'dfs',
  attempts: 2,
  walls: [
    false, false, false, false, false, false, false, false, false,
    false, true, false, true, false, true, false, true, false,
    false, false, false, true, false, false, false, false, false,
    true, true, false, true, true, true, true, true, true,
    false, false, false, true, false, false, false, false, false,
    false, true, true, true, true, true, true, true, false,
    false, true, false, false, false, false, false, false, false,
    false, true, false, true, true, true, true, true, true,
    false, false, false, false, false, false, false, false, false,
  ],
  start: 26,
  exit: 40,
  checkpoints: [2, 54, 56],
  par: 34,
  passages: 27,
  loops: 3,
};

beforeEach(() => clearPuzzleCache());

describe('daily puzzle determinism', () => {
  it('reproduces the golden puzzle for 2026-12-17 byte for byte', () => {
    expect(generatePuzzleForDateKey('2026-12-17')).toEqual(GOLDEN_2026_12_17);
  });

  it('regenerates to an identical puzzle (cache cleared) and uses the cache otherwise', () => {
    const first = generatePuzzleForDateKey('2026-12-17');
    expect(generatePuzzleForDateKey('2026-12-17')).toBe(first);
    clearPuzzleCache();
    expect(generatePuzzleForDateKey('2026-12-17')).toEqual(first);
    expect(generateCandidate('2026-12-17', 0)).toEqual(generateCandidate('2026-12-17', 0));
  });

  it('gives a different puzzle on the next UTC day', () => {
    const today = generatePuzzleForDateKey('2026-12-17');
    const tomorrow = generatePuzzleForDateKey('2026-12-18');
    expect(tomorrow.dateKey).toBe('2026-12-18');
    expect(tomorrow.challengeNumber).toBe('20261218');
    expect(tomorrow.walls).not.toEqual(today.walls);
    expect(tomorrow.seed).not.toBe(today.seed);
  });
});

describe('puzzle quality over time', () => {
  it('validates every puzzle for two full years (730 days) and keeps them unique', () => {
    const fingerprints = new Set<string>();
    let day = '2026-01-01';
    for (let i = 0; i < 730; i++) {
      const report = generatePuzzleWithReport(day, DIFFICULTY);
      const puzzle = report.puzzle;

      expect(report.accepted, `fallback used on ${day}`).toBe(true);
      expect(puzzle.generator).toBe('dfs');
      expect(puzzle.dateKey).toBe(day);
      expect(puzzle.challengeNumber).toBe(day.replace(/-/g, ''));
      expect(report.rejected).toBeLessThan(MAX_GENERATION_ATTEMPTS);

      const check = validatePuzzle(puzzle, DIFFICULTY);
      expect(check.errors, `invalid puzzle on ${day}`).toEqual([]);
      expect(check.valid).toBe(true);
      expect(check.optimalMoves).toBe(puzzle.par);
      expect(puzzle.par).toBeGreaterThanOrEqual(DIFFICULTY.minPar);
      expect(puzzle.par).toBeLessThanOrEqual(DIFFICULTY.maxPar);
      expect(puzzle.loops).toBeGreaterThanOrEqual(DIFFICULTY.minLoops);
      expect(puzzle.loops).toBeLessThanOrEqual(DIFFICULTY.maxLoops);

      // Every puzzle has a concrete, legal, order-respecting solution at PAR.
      const solution = solveOptimal({
        walls: puzzle.walls,
        start: puzzle.start,
        exit: puzzle.exit,
        checkpoints: puzzle.checkpoints,
      });
      expect(solution, `unsolvable on ${day}`).not.toBeNull();
      expect(solution!.moves).toBe(puzzle.par);
      expect(validateRoute(puzzle, solution!.path)).toEqual([]);

      fingerprints.add(`${puzzle.walls.map((w) => (w ? '1' : '0')).join('')}|${puzzle.start}|${puzzle.exit}|${puzzle.checkpoints.join(',')}`);
      day = addDays(day, 1);
    }
    expect(fingerprints.size).toBe(730);
  });

  it('tracks the difficulty distribution within its bounds', () => {
    const pars: number[] = [];
    let day = '2026-03-01';
    for (let i = 0; i < 200; i++) {
      pars.push(generatePuzzleForDateKey(day).par);
      day = addDays(day, 1);
    }
    const average = pars.reduce((a, b) => a + b, 0) / pars.length;
    expect(average).toBeGreaterThanOrEqual(28);
    expect(average).toBeLessThanOrEqual(34);
    expect(new Set(pars).size).toBeGreaterThan(5);
  });
});

describe('puzzle validation rejects bad puzzles', () => {
  const base = (): Puzzle => structuredClone(GOLDEN_2026_12_17);

  it('accepts the golden puzzle', () => {
    expect(validatePuzzle(base(), DIFFICULTY).valid).toBe(true);
  });

  it('rejects a puzzle that is too easy for the difficulty window', () => {
    const result = validatePuzzle(base(), { ...DIFFICULTY, minPar: 60 });
    expect(result.valid).toBe(false);
    expect(result.errors.join(' ')).toMatch(/too easy/);
  });

  it('rejects a puzzle that is too hard for the difficulty window', () => {
    const result = validatePuzzle(base(), { ...DIFFICULTY, maxPar: 20 });
    expect(result.valid).toBe(false);
    expect(result.errors.join(' ')).toMatch(/too hard/);
  });

  it('rejects a stored PAR that does not match the computed optimum', () => {
    const puzzle = base();
    puzzle.par = 30;
    const result = validatePuzzle(puzzle, DIFFICULTY);
    expect(result.valid).toBe(false);
    expect(result.errors.join(' ')).toMatch(/does not match computed optimum 34/);
  });

  it('rejects an unsolvable maze where the exit is walled off', () => {
    const puzzle = base();
    puzzle.walls[puzzle.exit] = true;
    expect(validatePuzzle(puzzle, DIFFICULTY).valid).toBe(false);
  });

  it('rejects an unreachable room (disconnected maze)', () => {
    // Open one extra wall cell between two regions without opening the
    // matching passage on the other side is impossible by construction, so
    // instead fully enclose the exit room by walling every adjacent corridor.
    const puzzle = base();
    const exit = puzzle.exit;
    for (const nb of [exit - 9, exit + 9, exit - 1, exit + 1]) {
      if (nb >= 0 && nb < 81) puzzle.walls[nb] = true;
    }
    const result = validatePuzzle(puzzle, DIFFICULTY);
    expect(result.valid).toBe(false);
  });

  it('rejects duplicate checkpoints or checkpoints on START/EXIT', () => {
    const dup = base();
    dup.checkpoints = [dup.checkpoints[0], dup.checkpoints[0], dup.checkpoints[2]];
    expect(validatePuzzle(dup, DIFFICULTY).valid).toBe(false);

    const onStart = base();
    onStart.checkpoints = [onStart.start, onStart.checkpoints[1], onStart.checkpoints[2]];
    expect(validatePuzzle(onStart, DIFFICULTY).valid).toBe(false);

    const sameEnds = base();
    sameEnds.exit = sameEnds.start;
    expect(validatePuzzle(sameEnds, DIFFICULTY).valid).toBe(false);
  });

  it('rejects malformed wall grids and broken room/wall structure', () => {
    const short = base();
    (short as { walls: boolean[] }).walls = short.walls.slice(0, 80);
    expect(validatePuzzle(short, DIFFICULTY).valid).toBe(false);

    const brokenRoom = base();
    brokenRoom.walls[24] = true; // room cell (2,6) turned into a wall
    expect(validatePuzzle(brokenRoom, DIFFICULTY).valid).toBe(false);

    const openStructuralWall = base();
    openStructuralWall.walls[10] = false; // (1,1) must always be a wall
    expect(validatePuzzle(openStructuralWall, DIFFICULTY).valid).toBe(false);
  });

  it('rejects too many or too few alternative passages', () => {
    expect(validatePuzzle({ ...base(), loops: 0 }, DIFFICULTY).errors.join(' ')).toMatch(/too few alternative passages/);
    expect(validatePuzzle({ ...base(), loops: 9 }, DIFFICULTY).errors.join(' ')).toMatch(/too many alternative passages/);
  });

  it('detects an illegal route (walls, diagonals, wrong order, early exit)', () => {
    const puzzle = base();
    // Diagonal jump.
    expect(validateRoute(puzzle, [puzzle.start, puzzle.start + 10]).join(' ')).toMatch(/not an orthogonal move/);
    // Through a wall.
    expect(validateRoute(puzzle, [puzzle.start, puzzle.start - 9, puzzle.start - 18]).length).toBeGreaterThan(0);
    // Skips checkpoints.
    expect(validateRoute(puzzle, [puzzle.start, puzzle.start - 9]).join(' ')).toMatch(/does not end at EXIT/);
  });
});

describe('fallback generator', () => {
  it('always yields a valid, solvable puzzle even when every candidate is rejected', () => {
    const impossible = { ...DIFFICULTY, minPar: 999, maxPar: 1000 };
    const report = generatePuzzleWithReport('2026-12-17', impossible);
    expect(report.accepted).toBe(false);
    expect(report.rejected).toBe(MAX_GENERATION_ATTEMPTS);
    expect(report.puzzle.generator).toBe('fallback');
    expect(report.puzzle.par).toBe(48);
    expect(report.puzzle.dateKey).toBe('2026-12-17');
    expect(validatePuzzle(report.puzzle, null).valid).toBe(true);
    const solution = solveOptimal({
      walls: report.puzzle.walls,
      start: report.puzzle.start,
      exit: report.puzzle.exit,
      checkpoints: report.puzzle.checkpoints,
    })!;
    expect(solution.moves).toBe(48);
    expect(validateRoute(report.puzzle, solution.path)).toEqual([]);
  });

  it('is deterministic per date', () => {
    expect(generateFallbackPuzzle('2026-12-17')).toEqual(generateFallbackPuzzle('2026-12-17'));
    expect(generateFallbackPuzzle('2026-12-17').challengeNumber).toBe('20261217');
  });

  it('also validates the primary candidate path when the first candidate is rejected', () => {
    // 2026-12-17 needs two attempts: candidate 0 fails difficulty and is rejected.
    const candidate0 = generateCandidate('2026-12-17', 0)!;
    const check0 = validatePuzzle(candidate0, DIFFICULTY);
    expect(check0.valid).toBe(false);
    const candidate1 = generateCandidate('2026-12-17', 1)!;
    expect(validatePuzzle(candidate1, DIFFICULTY).valid).toBe(true);
    expect(candidate1.attempts).toBe(2);
  });
});
