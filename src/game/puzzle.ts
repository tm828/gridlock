/**
 * Daily puzzle orchestrator.
 *
 * generatePuzzleForDateKey("2026-12-17") is a pure, deterministic function of
 * the UTC date and the game version. It hashes the date into a seed, generates
 * maze candidates, rejects those that are unsolvable or outside the difficulty
 * window, and falls back to a guaranteed-valid snake maze in the impossible
 * case that every candidate is rejected.
 */

import { buildFallbackMaze, buildMaze, type BuiltMaze } from './maze';
import { GAME_VERSION, GENERATOR_VERSION, challengeNumberFromDateKey, createRng, seedForAttempt, seedForDate } from './seed';
import { shortestPathLength } from './solver';
import type { Puzzle } from './types';
import { validatePuzzle, type DifficultyBounds, type ValidationResult } from './validate';

export const MAX_GENERATION_ATTEMPTS = 24;

/** Difficulty window for accepted puzzles. Optimal moves are always even. */
export const DIFFICULTY: DifficultyBounds = {
  minPar: 26,
  maxPar: 56,
  minLoops: 3,
  maxLoops: 5,
};

export const GENERATOR_OPTIONS = {
  extraMin: DIFFICULTY.minLoops,
  extraMax: DIFFICULTY.maxLoops,
};

export interface GenerationReport {
  puzzle: Puzzle;
  /** Attempts that were rejected before this puzzle was accepted. */
  rejected: number;
  accepted: boolean;
}

function assemble(
  maze: BuiltMaze,
  meta: Omit<Puzzle, 'walls' | 'start' | 'exit' | 'checkpoints' | 'par' | 'passages' | 'loops'>,
): Puzzle {
  const par = shortestPathLength({
    walls: maze.walls,
    start: maze.start,
    exit: maze.exit,
    checkpoints: maze.checkpoints,
  });
  return {
    ...meta,
    walls: maze.walls,
    start: maze.start,
    exit: maze.exit,
    checkpoints: maze.checkpoints,
    par: Number.isFinite(par) ? par : -1,
    passages: maze.passages,
    loops: maze.loops,
  };
}

/** Candidate `attempt` for a date. Deterministic in (dateKey, gameVersion, attempt). */
export function generateCandidate(dateKey: string, attempt: number): Puzzle | null {
  const baseSeed = seedForDate(dateKey, GAME_VERSION);
  const attemptSeed = attempt === 0 ? baseSeed : seedForAttempt(baseSeed, attempt);
  const rng = createRng(attemptSeed);
  const maze = buildMaze(rng, GENERATOR_OPTIONS);
  if (!maze) return null;
  return assemble(maze, {
    version: GAME_VERSION,
    generatorVersion: GENERATOR_VERSION,
    dateKey,
    challengeNumber: challengeNumberFromDateKey(dateKey),
    seed: baseSeed,
    generator: 'dfs',
    attempts: attempt + 1,
  });
}

/** Deterministic fallback used only if all randomized candidates are rejected. */
export function generateFallbackPuzzle(dateKey: string): Puzzle {
  const maze = buildFallbackMaze();
  return assemble(maze, {
    version: GAME_VERSION,
    generatorVersion: GENERATOR_VERSION,
    dateKey,
    challengeNumber: challengeNumberFromDateKey(dateKey),
    seed: seedForDate(dateKey, GAME_VERSION),
    generator: 'fallback',
    attempts: MAX_GENERATION_ATTEMPTS + 1,
  });
}

/** Run the full generate → solve → validate → accept/reject loop with a report. */
export function generatePuzzleWithReport(dateKey: string, bounds: DifficultyBounds | null = DIFFICULTY): GenerationReport {
  for (let attempt = 0; attempt < MAX_GENERATION_ATTEMPTS; attempt++) {
    const candidate = generateCandidate(dateKey, attempt);
    if (!candidate) continue;
    const result: ValidationResult = validatePuzzle(candidate, bounds);
    if (result.valid) return { puzzle: candidate, rejected: attempt, accepted: true };
  }

  const fallback = generateFallbackPuzzle(dateKey);
  const fallbackCheck = validatePuzzle(fallback, null);
  if (!fallbackCheck.valid) {
    // The fallback is constructed so this can never happen; fail loudly if it does.
    throw new Error(`GRIDLOCK fallback puzzle failed validation: ${fallbackCheck.errors.join('; ')}`);
  }
  return { puzzle: fallback, rejected: MAX_GENERATION_ATTEMPTS, accepted: false };
}

const cache = new Map<string, Puzzle>();

/**
 * The daily puzzle for a UTC date key ("YYYY-MM-DD").
 * Results are memoised per date for the lifetime of the page.
 */
export function generatePuzzleForDateKey(dateKey: string): Puzzle {
  const cacheKey = `${GAME_VERSION}|${GENERATOR_VERSION}|${dateKey}`;
  const cached = cache.get(cacheKey);
  if (cached) return cached;
  const puzzle = generatePuzzleWithReport(dateKey, DIFFICULTY).puzzle;
  cache.set(cacheKey, puzzle);
  return puzzle;
}

export function clearPuzzleCache(): void {
  cache.clear();
}
