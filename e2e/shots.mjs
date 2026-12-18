/**
 * Visual review helper: captures the main screens on desktop + mobile.
 * Usage: node e2e/shots.mjs  (with a preview server running on BASE_URL)
 */
import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BASE_URL, launchBrowser, readBoard, readHud, solveOptimal, walkPathWithKeys, waitFor } from './lib.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, 'screenshots');
await mkdir(outDir, { recursive: true });

const browser = await launchBrowser();

async function openPage(contextOptions) {
  const context = await browser.newContext(contextOptions);
  const page = await context.newPage();
  const errors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('pageerror', (error) => errors.push(String(error)));
  return { context, page, errors };
}

async function shoot(page, name, fullPage = false) {
  await page.waitForTimeout(450);
  await page.screenshot({ path: join(outDir, name), fullPage });
  console.log('captured', name);
}

async function flow(prefix, contextOptions) {
  const { context, page, errors } = await openPage(contextOptions);
  await page.goto(BASE_URL, { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready);
  await shoot(page, `${prefix}-home.png`);
  await shoot(page, `${prefix}-home-full.png`, true);

  await page.locator('[data-testid="play-button"]').click();
  await page.locator('[data-testid="board"]').waitFor();
  await shoot(page, `${prefix}-game-start.png`);

  const board = await readBoard(page);
  const solution = solveOptimal(board);
  // Play a few optimal moves so the trail + a collected checkpoint show.
  const partial = solution.path.slice(0, Math.min(11, solution.path.length));
  await walkPathWithKeys(page, partial);
  await page.waitForTimeout(350);
  await shoot(page, `${prefix}-game-progress.png`);

  // Finish the maze.
  await walkPathWithKeys(page, [partial.at(-1), ...solution.path.slice(partial.length)]);
  await page.locator('[data-testid="rating"]').waitFor({ timeout: 6000 });
  console.log(prefix, 'result:', await page.locator('[data-testid="rating"]').textContent(), 'moves', await page.locator('[data-testid="moves-final"]').textContent());
  await shoot(page, `${prefix}-results.png`);
  await shoot(page, `${prefix}-results-full.png`, true);

  await page.locator('[data-testid="stats-button"]').click();
  await shoot(page, `${prefix}-stats.png`);
  await shoot(page, `${prefix}-stats-full.png`, true);

  await page.locator('button[aria-label="GRIDLOCK home"]').click();
  await shoot(page, `${prefix}-home-solved.png`);

  // How to play dialog
  await page.goto(BASE_URL, { waitUntil: 'networkidle' });
  await page.locator('nav button:visible', { hasText: 'How to play' }).or(page.locator('nav button[aria-label="How to play"]:visible')).first().click();
  await shoot(page, `${prefix}-howto.png`);

  if (errors.length) console.log(prefix, 'CONSOLE ERRORS:', errors);
  await context.close();
}

await flow('desktop', { viewport: { width: 1440, height: 900 } });
await flow('mobile', {
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  isMobile: true,
  deviceScaleFactor: 2,
});

await browser.close();
console.log('done ->', outDir);
