/**
 * Sharing: spoiler-free result grid, share message, Web Share API with a
 * clipboard fallback.
 *
 * Shared messages never contain maze layout, route, checkpoint locations,
 * PAR or timings of intermediate moves — only the challenge number, the
 * player's move count and a coarse efficiency grid.
 */

export type GridTile = 'filled' | 'empty';

export const SHARE_GRID_COLS = 3;
export const SHARE_GRID_TILES = 9;

export const SHARE_EMOJI_FILLED = '\u{1F7E9}'; // green square
export const SHARE_EMOJI_EMPTY = '\u2B1B'; // black large square

/**
 * Number of lime tiles in the 3x3 result grid: one tile per ninth of
 * efficiency, rounded, and never fewer than one (a finish is still a finish).
 */
export function gridTilesFilled(efficiency: number): number {
  const clamped = Math.max(0, Math.min(100, efficiency));
  return Math.max(1, Math.min(SHARE_GRID_TILES, Math.round((clamped / 100) * SHARE_GRID_TILES)));
}

/** 3x3 grid of tiles, filled from the top-left in reading order. */
export function buildResultGrid(efficiency: number): GridTile[][] {
  const filled = gridTilesFilled(efficiency);
  const rows: GridTile[][] = [];
  let index = 0;
  for (let r = 0; r < SHARE_GRID_COLS; r++) {
    const row: GridTile[] = [];
    for (let c = 0; c < SHARE_GRID_COLS; c++) {
      row.push(index < filled ? 'filled' : 'empty');
      index += 1;
    }
    rows.push(row);
  }
  return rows;
}

export function gridToEmoji(grid: readonly GridTile[][]): string[] {
  return grid.map((row) =>
    row.map((tile) => (tile === 'filled' ? SHARE_EMOJI_FILLED : SHARE_EMOJI_EMPTY)).join(''),
  );
}

export interface ShareResultInput {
  challengeNumber: string;
  moves: number;
  efficiency: number;
}

export interface SharePayload {
  title: string;
  text: string;
  url: string;
}

/**
 * The public URL of the game, stripped of query/hash so the recipient always
 * lands on today's daily challenge.
 */
export function getGameUrl(location: { origin: string; pathname: string }): string {
  let pathname = location.pathname || '/';
  pathname = pathname.replace(/index\.html?$/i, '');
  if (!pathname.startsWith('/')) pathname = `/${pathname}`;
  return `${location.origin}${pathname}`;
}

/** Spoiler-free share message. */
export function buildShareText(result: ShareResultInput, url: string): string {
  const grid = gridToEmoji(buildResultGrid(result.efficiency)).join('\n');
  return [
    `I just completed GRIDLOCK #${result.challengeNumber} in ${result.moves} moves.`,
    '',
    grid,
    '',
    'Can you beat me?',
    '',
    `Play today's challenge: ${url}`,
  ].join('\n');
}

export function buildSharePayload(result: ShareResultInput, url: string): SharePayload {
  return {
    title: `GRIDLOCK #${result.challengeNumber}`,
    text: buildShareText(result, url),
    url,
  };
}

/* ------------------------------------------------------------------ */
/* Platform share / clipboard                                          */
/* ------------------------------------------------------------------ */

export interface ShareEnvironment {
  share?: (data: { title?: string; text: string }) => Promise<void>;
  clipboard?: { writeText(text: string): Promise<void> };
}

export type ShareOutcome = 'shared' | 'copied' | 'cancelled' | 'failed';

function isAbortError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'name' in error &&
    (error as { name?: string }).name === 'AbortError'
  );
}

/** Copy text to the clipboard. Returns true on success. */
export async function copyText(
  text: string,
  clipboard: { writeText(text: string): Promise<void> } | undefined,
): Promise<boolean> {
  if (!clipboard) return false;
  try {
    await clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/**
 * Share the payload: native Web Share API when available, clipboard fallback
 * otherwise. A dismissed native sheet resolves to "cancelled" (nothing is
 * copied); any other share failure falls back to the clipboard.
 *
 * The URL is included inside `text` (not as a separate `url` field) so the
 * message is never duplicated by the operating system's share sheet.
 */
export async function shareResult(
  payload: SharePayload,
  env: ShareEnvironment,
): Promise<ShareOutcome> {
  const data: { title?: string; text: string } = { text: payload.text };
  if (payload.title) data.title = payload.title;

  if (env.share) {
    try {
      await env.share(data);
      return 'shared';
    } catch (error) {
      if (isAbortError(error)) return 'cancelled';
      // Fall through to clipboard for non-cancellation errors.
    }
  }
  const copied = await copyText(payload.text, env.clipboard);
  return copied ? 'copied' : 'failed';
}
