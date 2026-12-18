import { describe, expect, it, vi } from 'vitest';
import {
  SHARE_EMOJI_EMPTY,
  SHARE_EMOJI_FILLED,
  buildResultGrid,
  buildSharePayload,
  buildShareText,
  copyText,
  getGameUrl,
  gridTilesFilled,
  gridToEmoji,
  shareResult,
  type ShareEnvironment,
  type SharePayload,
} from './share';

const URL_UNDER_TEST = 'https://gridlock.game/';

describe('spoiler-free result grid', () => {
  it('fills one of nine tiles per ninth of efficiency (rounded, min 1)', () => {
    expect(gridTilesFilled(100)).toBe(9);
    expect(gridTilesFilled(89)).toBe(8);
    expect(gridTilesFilled(83)).toBe(7); // 7.47 -> 7
    expect(gridTilesFilled(78)).toBe(7);
    expect(gridTilesFilled(60)).toBe(5); // 5.4 -> 5
    expect(gridTilesFilled(50)).toBe(5); // 4.5 -> 5
    expect(gridTilesFilled(10)).toBe(1); // never zero tiles
    expect(gridTilesFilled(0)).toBe(1);
    expect(gridTilesFilled(-20)).toBe(1);
    expect(gridTilesFilled(140)).toBe(9);
  });

  it('builds a 3x3 grid filled in reading order', () => {
    const grid = buildResultGrid(89); // 8 filled, 1 empty
    expect(grid).toHaveLength(3);
    for (const row of grid) expect(row).toHaveLength(3);
    expect(grid.flat().filter((t) => t === 'filled')).toHaveLength(8);
    expect(grid[2][2]).toBe('empty');
    expect(grid[0][0]).toBe('filled');

    const perfect = buildResultGrid(100);
    expect(perfect.flat().every((t) => t === 'filled')).toBe(true);
  });

  it('renders emoji rows in three columns', () => {
    const emoji = gridToEmoji(buildResultGrid(89));
    expect(emoji).toEqual([
      `${SHARE_EMOJI_FILLED}${SHARE_EMOJI_FILLED}${SHARE_EMOJI_FILLED}`,
      `${SHARE_EMOJI_FILLED}${SHARE_EMOJI_FILLED}${SHARE_EMOJI_FILLED}`,
      `${SHARE_EMOJI_FILLED}${SHARE_EMOJI_FILLED}${SHARE_EMOJI_EMPTY}`,
    ]);
    const perfect = gridToEmoji(buildResultGrid(100));
    expect(perfect).toEqual([
      SHARE_EMOJI_FILLED.repeat(3),
      SHARE_EMOJI_FILLED.repeat(3),
      SHARE_EMOJI_FILLED.repeat(3),
    ]);
  });
});

describe('game URL', () => {
  it('is origin + path, ready for any deployment location', () => {
    expect(getGameUrl({ origin: 'https://gridlock.game', pathname: '/' })).toBe('https://gridlock.game/');
    expect(getGameUrl({ origin: 'https://example.com', pathname: '/gridlock/' })).toBe('https://example.com/gridlock/');
    expect(getGameUrl({ origin: 'https://example.com', pathname: '/gridlock/index.html' })).toBe('https://example.com/gridlock/');
    expect(getGameUrl({ origin: 'http://localhost:5173', pathname: '' })).toBe('http://localhost:5173/');
  });
});

describe('share message', () => {
  const result = { challengeNumber: '20261217', moves: 27, efficiency: 89 };
  const text = buildShareText(result, URL_UNDER_TEST);

  it('matches the required viral copy exactly', () => {
    const expected = [
      'I just completed GRIDLOCK #20261217 in 27 moves.',
      '',
      `${SHARE_EMOJI_FILLED}${SHARE_EMOJI_FILLED}${SHARE_EMOJI_FILLED}`,
      `${SHARE_EMOJI_FILLED}${SHARE_EMOJI_FILLED}${SHARE_EMOJI_FILLED}`,
      `${SHARE_EMOJI_FILLED}${SHARE_EMOJI_FILLED}${SHARE_EMOJI_EMPTY}`,
      '',
      'Can you beat me?',
      '',
      "Play today's challenge: https://gridlock.game/",
    ].join('\n');
    expect(text).toBe(expected);
  });

  it('contains a working game URL and no solution spoilers', () => {
    expect(text).toContain('https://gridlock.game/');
    const lower = text.toLowerCase();
    // No PAR, time, route, checkpoint or maze-layout information.
    for (const forbidden of ['par', 'checkpoint', 'wall', 'route', 'solution', '00:', 'maze']) {
      expect(lower).not.toContain(forbidden);
    }
    // The only digits are the challenge number and the move count.
    expect(text.replace(/https?:\/\/\S+/g, '').match(/\d+/g)).toEqual(['20261217', '27']);
  });

  it('builds a payload whose text includes the URL and whose title carries the challenge number', () => {
    const payload = buildSharePayload(result, URL_UNDER_TEST);
    expect(payload.title).toBe('GRIDLOCK #20261217');
    expect(payload.url).toBe(URL_UNDER_TEST);
    expect(payload.text).toBe(text);
  });
});

describe('native share with clipboard fallback', () => {
  const payload = buildSharePayload(
    { challengeNumber: '20261217', moves: 27, efficiency: 89 },
    URL_UNDER_TEST,
  );

  it('uses the Web Share API when available and does not touch the clipboard', async () => {
    const share = vi.fn(async () => undefined);
    const writeText = vi.fn(async () => undefined);
    const env: ShareEnvironment = { share, clipboard: { writeText } };
    await expect(shareResult(payload, env)).resolves.toBe('shared');
    expect(share).toHaveBeenCalledTimes(1);
    expect(share).toHaveBeenCalledWith({ title: payload.title, text: payload.text });
    expect(writeText).not.toHaveBeenCalled();
  });

  it('falls back to the clipboard when Web Share is unavailable', async () => {
    const writeText = vi.fn(async () => undefined);
    await expect(shareResult(payload, { clipboard: { writeText } })).resolves.toBe('copied');
    expect(writeText).toHaveBeenCalledWith(payload.text);
  });

  it('treats a dismissed share sheet as cancelled and does not copy', async () => {
    const abort = Object.assign(new Error('Share canceled'), { name: 'AbortError' });
    const share = vi.fn(async () => {
      throw abort;
    });
    const writeText = vi.fn(async () => undefined);
    await expect(shareResult(payload, { share, clipboard: { writeText } })).resolves.toBe('cancelled');
    expect(writeText).not.toHaveBeenCalled();
  });

  it('falls back to the clipboard for non-cancellation share errors', async () => {
    const share = vi.fn(async () => {
      throw new Error('NotAllowedError');
    });
    const writeText = vi.fn(async () => undefined);
    await expect(shareResult(payload, { share, clipboard: { writeText } })).resolves.toBe('copied');
    expect(writeText).toHaveBeenCalledWith(payload.text);
  });

  it('reports failure when neither mechanism works', async () => {
    const share = vi.fn(async () => {
      throw new Error('boom');
    });
    const writeText = vi.fn(async () => {
      throw new Error('denied');
    });
    await expect(shareResult(payload, { share, clipboard: { writeText } })).resolves.toBe('failed');
    await expect(shareResult(payload, {})).resolves.toBe('failed');
  });

  it('copyText handles missing and failing clipboards', async () => {
    expect(await copyText('x', undefined)).toBe(false);
    expect(await copyText('x', { writeText: async () => undefined })).toBe(true);
    expect(
      await copyText('x', {
        writeText: async () => {
          throw new Error('no');
        },
      }),
    ).toBe(false);
  });

  it('never mutates or truncates the payload', async () => {
    const frozen: SharePayload = Object.freeze({ ...payload });
    const writeText = vi.fn(async () => undefined);
    await shareResult(frozen, { clipboard: { writeText } });
    expect(frozen.text).toBe(payload.text);
  });
});
