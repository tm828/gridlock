# GRIDLOCK

**The daily maze challenge.** Three checkpoints. One exit. How few moves can you make?

A polished, mobile-first daily puzzle game: everyone in the world gets the exact same 9×9 maze
each UTC day, can finish it in an optimal number of moves (**PAR**), and can challenge friends
with a spoiler-free emoji share card. No accounts, no backend, no tracking — all progress is
stored locally under an anonymous player id.

Built with **React 19 + TypeScript + Tailwind CSS v4 + Vite 7**, with a framework-free game core.

**Live:** https://tm828.github.io/gridlock/ · **Source:** https://github.com/tm828/gridlock

---

## Quick start

Requires Node **20.19+ / 22.12+** (Vite 7). Any current LTS works.

```bash
npm install
npm run dev        # local dev server at http://localhost:5173
npm run build      # typecheck + production bundle in dist/
npm run preview    # serve the production build at http://localhost:4173
```

### Quality gates

```bash
npm run typecheck  # tsc -b --noEmit
npm run test       # 134 Vitest unit tests (game logic only, Node environment)
npm run test:e2e   # 18 real-browser end-to-end tests (requires a prior build)
npm run qa         # typecheck -> unit tests -> build -> e2e, in that order
```

The E2E suite (`e2e/run.mjs`) uses `playwright-core` against an **already-installed** Chromium-based
browser (no browser download needed):

- Default executable: `C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe` (Windows).
  Override with `GRIDLOCK_BROWSER=/path/to/chrome-or-edge`.
- Target URL defaults to `http://localhost:4173/`. If nothing is listening there, the suite starts
  `vite preview` itself (so run `npm run build` first). Override with `GRIDLOCK_URL=http://host:port/`.
- Run a subset with ids: `node e2e/run.mjs 5 6 11a`.

`e2e/shots.mjs` (with the preview server running) captures desktop 1440×900 and mobile 390×844
screenshots of every screen into `e2e/screenshots/` for visual review.

### Deploying to GitHub Pages

The repo is pre-wired for GitHub Pages: `.github/workflows/deploy.yml` runs the unit tests and
production build on every push to `main`, then publishes `dist/` as a Pages deployment. Because
Vite uses a relative base (`base: './'`) and the app routes via URL hashes, the build works from
any repository sub-path (`https://<you>.github.io/gridlock/`) with no extra configuration.

This repo is already live at **https://tm828.github.io/gridlock/** — the steps below are the
one-time setup that was used and the recipe for deploying a fork elsewhere.

1. Create a new **public** empty repository on GitHub (for example `gridlock`) — do not add a
   README, licence or `.gitignore`.
2. Point this local repo at it and push:
   ```bash
   git remote add origin git@github.com:<you>/gridlock.git   # or the https:// URL
   git push -u origin main
   ```
3. In the repository: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
4. The workflow starts on the push to `main` (or run it from the **Actions** tab). When it turns
   green, the game is live at `https://<you>.github.io/gridlock/`.

`e2e/run.mjs` is intentionally not part of the Pages workflow: it needs a local Chromium-based
browser and is run locally via `npm run qa`.

---

## Game rules (as implemented)

| Rule | Behaviour |
| --- | --- |
| Board | 9×9 grid. Rooms sit on even/even cells; odd/odd cells are always structural walls. |
| Start / Exit | One START (ring marker), one EXIT (door icon), placed as the farthest-apart room pair in the maze. |
| Checkpoints | Three numbered checkpoints (1, 2, 3) along a valid route from start to exit. |
| Collection order | Only the *next* checkpoint can be collected. Stepping on 2 or 3 early does nothing (no move penalty on the tile itself beyond the move taken). Collected checkpoints stay collected forever. |
| Exit | Locked until all three checkpoints are collected. Stepping on a locked exit is a normal move (it costs a move) and does not finish the run. |
| Movement | One orthogonal step into an open (non-wall) cell: arrow keys, WASD, tapping an adjacent tile, swiping the board, or the on-screen D-pad on touch devices. Off-board and wall moves are rejected and never counted. |
| Move counter | Increments on every accepted move. **Never decreases** — not on backtracking, not on undo. |
| Backtracking | Ordinary movement: walking back onto an earlier tile costs a move and extends the trail. |
| Undo (`Z` or button) | Steps back one tile along the recorded path. It refunds **nothing**: moves stay, collected checkpoints stay, clock keeps running. Disabled at the start tile. |
| Timer | Starts on the first accepted move. Idle time before the first move does not count. Pauses when the tab is hidden and resumes when visible. Stops at the finish. |
| Restart (`R` or button) | Asks for confirmation when moves > 0. Resets position, moves, checkpoints and timer. Before the first official finish this is always allowed; after it, you are in practice mode anyway. |
| Finishing | Entering the unlocked exit wins. A completion effect plays for 1.15 s, then the Results screen opens. |
| Official score | The **first** completed run for a UTC date is stored as that day's official result. Later runs are practice: they are playable and show a practice note, but cannot change the stored result. |

### Efficiency and ratings

```
efficiency = round(PAR / actualMoves × 100)      // PAR is the optimal move count
```

| Rating | Condition | Result headline |
| --- | --- | --- |
| **Perfect** | moves = PAR | "The optimal route. Not a single move wasted." |
| **Excellent** | PAR + 1 … PAR + 3 | "Within a few moves of the perfect route." |
| **Good** | PAR + 4 … PAR + 7 | "Maze solved. A tighter route is waiting tomorrow." |
| **Completed** | more than PAR + 7 | "Three checkpoints collected and out the exit…" |

`extraMoves = moves − PAR`. Shared/ranked results compare by **fewer moves first, then faster
time** (`compareResults` in `src/game/scoring.ts`).

---

## Daily puzzle generation

Everything is deterministic from the UTC date and a fixed game version — no server, no storage of
puzzles. Any browser, any timezone computing the same UTC date produces the identical puzzle.

1. **Date key**: `YYYY-MM-DD` in UTC. Challenge number = `YYYYMMDD`.
2. **Seed**: `xmur3("GRIDLOCK|" + GAME_VERSION + "|" + dateKey)()` (`GAME_VERSION = "gridlock-v1"`),
   with `mulberry32` as the PRNG. Changing the generator in a way that alters output must bump
   `GAME_VERSION`; that starts a new puzzle lineage without breaking the seed format.
3. **Attempt loop** (up to 24 attempts, attempt `n` gets its own derived seed):
   - Randomized depth-first search over the 5×5 room lattice, producing a spanning tree
     (24 room-to-room passages).
   - Add 3–5 extra loop passages (random non-tree room edges) to create route choices.
   - Pick start and exit as the farthest-apart room pair (BFS over the spanning tree).
   - Place checkpoints 1, 2, 3 along the spanning-tree route at roughly 25%, 50% and 75%,
     with a little seeded jitter so they do not always sit on the same step.
   - Compute **PAR** with `solveOptimal`: BFS over `(cell, checkpointsCollected)` states on the
     real maze (not just the spanning tree), because loops and checkpoint order matter.
   - Accept only if the puzzle passes `validatePuzzle` and difficulty bounds:
     `minPar 26 ≤ PAR ≤ maxPar 56`, `3 ≤ loops ≤ 5`, PAR even, valid start/exit/checkpoints,
     checkpoints reachable in order, exit reachable after collecting all three.
4. **Fallback**: if every attempt is rejected, a fixed serpentine maze (PAR 48, 0 loops) is
   returned and validated without bounds. The generated maze is therefore always solvable.
   (Measured across a 10-year window: PAR 26–48, median 30, zero fallbacks.)
5. **Golden reference** — `2026-12-17`: seed `1399491460`, PAR 34, start cell 26, exit cell 40,
   checkpoints `[2, 54, 56]`, 3 loops, generated on attempt 2. Unit tests pin this, so any
   accidental change to the generator or PRNG is caught immediately.

`node scripts/measure.ts [startDate] [days]` prints PAR distribution, rejection/fallback counts
and whether checkpoint order ever changes the optimal distance.
`node scripts/golden.ts` prints the golden puzzle as ASCII for debugging.
(Both are dev-only helpers outside the app bundle; Node ≥ 22.18 / 26 runs the `.ts` directly.)

---

## Sharing

Press **Challenge a friend** on the Results screen. The shared message is built by
`buildShareText` in `src/game/share.ts` and is exactly:

```
I just completed GRIDLOCK #20261218 in 28 moves.

🟩🟩🟩
🟩🟩🟩
🟩🟩🟩

Can you beat me?

Play today's challenge: https://your-host/
```

- **Spoiler-free**: only the challenge number, move count, a coarse 3×3 efficiency grid and the
  playable URL. No PAR, time, efficiency percentage, checkpoints, walls, route or "maze" wording.
- **Grid**: one tile per ninth of efficiency, rounded, at least one tile; filled tiles are lime
  green in reading order. It is a 3×3 *vibe* indicator, not the maze shape.
- **URL**: `origin + pathname` with any trailing `index.html` stripped and no query/hash, so the
  recipient always lands on today's Home screen (and never on a pre-filled result page).
- **Delivery order**: native Web Share API (`navigator.share({ title, text })`, URL inside `text`
  to avoid duplicate links) → clipboard copy on failure or when Web Share is missing → a
  selectable read-only textarea if both fail. A dismissed share sheet (`AbortError`) is reported
  as cancelled and does not copy anything. "Copy message" always copies the same text.
- Share actions always use the **official** result, even when viewing after a practice run.

---

## Persistence

Single `localStorage` key: **`gridlock:v1:player`**. Individual keys are deliberately not used.

```ts
interface PlayerStore {
  version: 1;
  playerId: string;                 // "gl_<uuid>" anonymous, persistent, not an account
  createdAt: number;
  results: Record<string, DailyResult>;     // keyed by "YYYY-MM-DD"; first finish only
  officialAttempts: Record<string, number>; // 1 once a date has an official result
  active: ActiveGameSnapshot | null;        // today's in-progress run, if any
}
```

- Every read is defensive (`parseStore` / `sanitizeResult`): corrupt JSON, wrong versions, bad
  cells, non-adjacent paths, unknown ratings and mismatched date keys are discarded and repaired
  rather than crashing. If `localStorage` is unavailable the app keeps working in memory.
- **In-progress snapshot**: saved after every state-changing action (move, checkpoint, locked-exit
  attempt, undo, restart, tab hide), with elapsed time banked. On reload or returning to the game
  the run is restored and the clock resumes immediately (time spent on Home is not counted).
- **Official result**: written once, atomically with clearing `active`. `recordOfficialResult`
  refuses a second submission for the same date (`accepted: false`) and returns the stored result;
  the UI shows a practice note instead of overwriting anything.
- **History** is never pruned by the app; stats are derived from `results` on each render
  (`src/game/stats.ts`). Streak counts consecutive solved days ending today, or ending yesterday
  while today's maze is still open (grace period). A full missed day breaks the current streak;
  `longestStreak` is computed from the full sorted history.
- To reset locally: clear the `gridlock:v1:player` key (or `localStorage.clear()`).

---

## Screens & routing

Hash routing only (works on any static host, including sub-paths):

| Route | Screen |
| --- | --- |
| `#/` | **Home** — wordmark, live blueprint of today's walls (not the route), streak / best / solved strip, countdown to 00:00 UTC. CTA becomes "View today's result" + "Replay" after the official finish. |
| `#/play` | **Gameplay** — HUD (moves, PAR, live timer, checkpoint track), board, Undo / Restart, touch D-pad, practice banner when replaying a solved day. |
| `#/results` | **Results** — rating, moves, PAR / extra moves / efficiency / time, Challenge a friend, Copy message, View statistics, Replay, and the spoiler-free share card preview. Shows a friendly "still open" state when today is not solved. |
| `#/stats` | **Statistics** — streak, totals, personal best, average/best efficiency, average over PAR, today's status, and full history (newest first). Friendly empty state on first run. |

Global pieces: sticky-lite header with home / how-to-play / stats, **How to play** dialog with
focus trap, Escape-to-close and focus restore, `useNow` clock driving countdown and rolling over
to the new puzzle at 00:00 UTC (the game screen remounts via `key={dateKey}` so a run in progress
cannot leak across days). Unknown hashes fall back to Home.

### Controls

| Action | Desktop | Touch |
| --- | --- | --- |
| Move | Arrow keys / WASD / click an adjacent tile | Tap an adjacent tile / swipe board / D-pad |
| Undo | `Z` or button | Undo button |
| Restart | `R` or button (confirm dialog if moves > 0) | Restart button |

Keyboard input is ignored while any dialog is open or while typing in a field, arrow keys call
`preventDefault()` so the page never scrolls during play, and the board implements the swipe
gesture so only the click trailing that same gesture is suppressed (a tap immediately after a
swipe still works).

---

## Architecture

```
src/
  main.tsx                 entry: fonts + styles + <App/>
  App.tsx                  store, hash-route switch, header, win/snapshot handlers, date rollover
  styles/index.css         Tailwind v4 @theme tokens, primitives, board/game/results/stats CSS,
                           keyframes, reduced-motion, coarse-pointer D-pad visibility
  hooks/
    useHashRoute.ts        hash -> Screen
    useNow.ts              interval-based clock
  components/
    HomeScreen.tsx  GameScreen.tsx  ResultsScreen.tsx  StatsScreen.tsx
    Board.tsx             9x9 grid, player token, trail, pointers/swipe, bump feedback
    Blueprint.tsx         decorative mini maze for Home (walls only)
    Dialog.tsx            modal with focus trap, Escape, scroll lock, focus restore
    HowToPlayDialog.tsx   modal explaining the five-step rules
    Logo.tsx  Icons.tsx   inline SVG brand + icons (no icon library)
  game/                   framework-free, fully unit-tested core
    seed.ts               UTC date keys, countdown, GAME_VERSION, xmur3 + mulberry32
    maze.ts               room graph, randomized DFS spanning tree, loops, checkpoints
    solver.ts             BFS shortest paths, ordered vs unordered checkpoint distance
    validate.ts           shape, connectivity, checkpoint-order, route and full puzzle checks
    puzzle.ts             attempt loop, difficulty bounds, fallback, Puzzle type assembly
    engine.ts             pure game state machine: move / undo / restart / timer banking,
                          snapshotGame / restoreGame
    scoring.ts            ratings, efficiency, formatTime, compareResults
    share.ts              grid tiles, share text/payload, getGameUrl, shareResult/copyText
    persistence.ts        store schema, sanitize/parse/save, recordOfficialResult, active game
    stats.ts              streak (with grace), personal best, averages, history rows
    leaderboard.ts        adapter seam + NullLeaderboardAdapter + ranking helpers
    types.ts              shared types and constants
```

Design principles:

- **Pure core, thin UI.** `src/game/*` has no React or DOM imports (except guarded
  `typeof window` checks in storage helpers) and is tested in Node. UI hooks only translate
  events into pure transitions (`stateRef` + `act()` in `GameScreen`).
- **No fake data.** There is no leaderboard in the MVP; `NullLeaderboardAdapter` is a no-op.
- **No paid/external services.** Fonts (Archivo Variable, JetBrains Mono Variable) are bundled
  from `@fontsource-variable/*`; icons and logo are inline SVG.

### Visual system

Dark charcoal ink `#0d0f0e` on off-white bone `#ecebe2`, with a single restrained lime accent
`#c3ee4f`. Tokens live in `src/styles/index.css` under `@theme` (`ink`, `ink-2`, `ink-3`, `tile`,
`bone`, `ash`, `dim`, `lime`, `lime-hi`, `line`, `line-strong`). Typography: Archivo Variable for
display/UI, JetBrains Mono for labels and numerals. Motion: short CSS transitions for the player
token, checkpoint pops and exit wave; everything is disabled under `prefers-reduced-motion`.
The D-pad is only displayed on coarse pointers (`@media (pointer: coarse)`).

---

## QA checklist → coverage

`npm run qa` runs everything below. Every item is covered at least once by a unit test and by the
E2E suite (`e2e/run.mjs`, real browser via Edge/Chromium).

| # | Checklist item | Unit tests | E2E test |
| --- | --- | --- | --- |
| 1 | Same date → identical puzzle everywhere | `seed`, `puzzle`, `maze` | `1` (two contexts in `Pacific/Kiritimati` vs `Pacific/Pago_Pago`), `11a` (recipient context) |
| 2 | Different date → different puzzle; new puzzle at 00:00 UTC | `seed`, `puzzle`, `maze` | `2` (two dates + mocked clock rollover across 00:00 UTC, new blueprint, countdown reset) |
| 3 | Maze has at least one valid solution | `solver`, `validate`, `puzzle` (730-day sweep, fallback) | `3+4`, `6`, every E2E run solves the real board end-to-end with an independent BFS |
| 4 | PAR equals the true optimal move count | `solver`, `puzzle`, `validate` | `1`, `3+4` (independent BFS compared against displayed PAR and final moves) |
| 5 | No move into or through walls; rejects never count | `engine` | `5`, `R3` (keyboard + taps; wall probes do not change moves or position; timer stays 00:00 before first legal move) |
| 6 | Checkpoints only in order; exit locked until 3 collected | `engine`, `validate`, `solver` | `3+4` (HUD track state after every move), `6` (walks to the exit avoiding checkpoint 1; locked exit does not finish or record) |
| 7 | Backtracking works and costs moves; undo/restart behave | `engine` | `7`, `7b`, `R3` (backtrack, undo button, `Z` ×4, cancelled restart via Escape, confirmed restart resets, arrows do nothing behind a dialog) |
| 8 | Move counter and timer are correct | `engine`, `scoring` | `3+4`, `8` (idle time ignored, starts on first move, pauses when hidden, resumes, stops at finish, banked time checked), `9a` |
| 9 | Progress and results survive refresh | `persistence`, `stats` | `9a` (mid-run refresh + Home round-trip), `9b` (official result, player id, Home strip and Statistics identical after reload) |
| 10 | Cannot inflate the daily result by replaying | `persistence`, `share` | `10` (PAR+2 official → PAR replay; rating, moves, stored result and history unchanged; officialAttempts = 1), `9b` |
| 11 | Share URL works, message is spoiler-free, no leaks | `share` | `11a` (Web Share payload, exact text, 3×3 grid, forbidden-word and digit audit, URL has no hash/query, fresh visitor gets the same maze), `11b` (clipboard fallback + copy button), `11c` (manual copy fallback) |
| 12 | Mobile and desktop work | `—` | `12` (390×844 touch: no horizontal overflow, wordmark + CTA fit, D-pad visible, tap / swipe / D-pad / tap-through-to-finish, button sizes, stats fit), all other E2E tests run at 1280–1440 px desktop |

Extras covered by the suite: seeded multi-day stats and streak grace (`R1`), first-run empty states,
how-to-play dialog focus trap and keyboard isolation (`R2`), WASD, disabled-cell clicks, arrow keys
not scrolling (`R3`), console/page-error assertions on every E2E test.

---

## Deliberately out of scope for the MVP

- **Accounts / cloud sync / global leaderboard.** Local-only, anonymous. The adapter seam is in
  `src/game/leaderboard.ts`; the migration path is sketched there:
  1. Create a `daily_results` table keyed by `(date_key, player_id)` so the first insert per
     player per day wins (`insert ... on conflict do nothing`).
  2. Implement `LeaderboardAdapter.submit` / `fetchDaily` against it (Supabase or any API) and
     call `submit` only when `recordOfficialResult` reports `accepted: true`.
  3. Add a server-side check that `moves` is plausible for the date (or verify against your own
     copy of the deterministic generator) before trusting a submission.
  Rankings use `moves asc, time_ms asc` (`rankLeaderboard` implements tie-sharing).
- **Anti-cheat beyond client honesty.** The client is fully capable of faking localStorage; a
  leaderboard needs the server-side validation above.
- **Native apps / push notifications / i18n.** Not included.

---

## Notes & known limits

- There is no settings screen by design: no theme toggle (the game is dark by design) and no
  reset button in the UI. Clearing `gridlock:v1:player` resets progress and keeps the same
  device flow.
- A run restored after a refresh resumes the timer immediately; time spent on the Home screen
  between visits is not added to the clock.
- The timer displays `MM:SS` and lets minutes grow past 60 rather than wrapping (`75:03` for a
  75-minute run); stored `timeMs` is millisecond-accurate.
- The E2E suite depends on a locally installed Edge/Chrome and a successful `npm run build`
  beforehand (when it has to start `vite preview` itself).
