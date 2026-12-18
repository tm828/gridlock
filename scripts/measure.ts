import { generatePuzzleWithReport, DIFFICULTY, generatePuzzleForDateKey } from '../src/game/puzzle';
import { addDays } from '../src/game/seed';
import { compareOrderedVsUnordered } from '../src/game/solver';

const start = process.argv[2] ?? '2026-01-01';
const days = Number(process.argv[3] ?? 365);

const pars: number[] = [];
const rej: number[] = [];
let fallback = 0;
let orderMatters = 0;
const fingerprints = new Set<string>();
const t0 = performance.now();
const samples: string[] = [];

for (let i = 0; i < days; i++) {
  const dateKey = addDays(start, i);
  const report = generatePuzzleWithReport(dateKey, DIFFICULTY);
  const p = report.puzzle;
  pars.push(p.par);
  rej.push(report.rejected);
  if (!report.accepted) fallback++;
  fingerprints.add(p.walls.map((w) => (w ? '1' : '0')).join('') + `|${p.start}|${p.exit}|${p.checkpoints.join(',')}`);
  const cmp = compareOrderedVsUnordered({ walls: p.walls, start: p.start, exit: p.exit, checkpoints: p.checkpoints });
  if (cmp.distance < cmp.orderedDistance) orderMatters++;
  if (i < 5) samples.push(`${dateKey} par=${p.par} loops=${p.loops} attempts=${p.attempts} ordered=${cmp.orderedDistance} unordered=${cmp.distance}`);
}
const elapsed = performance.now() - t0;

const sorted = [...pars].sort((a, b) => a - b);
const pct = (q: number) => sorted[Math.floor((sorted.length - 1) * q)];
const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

console.log(`days=${days} from ${start} in ${elapsed.toFixed(0)}ms (${(elapsed / days).toFixed(2)}ms/day)`);
console.log(`par min=${sorted[0]} p10=${pct(0.1)} p25=${pct(0.25)} median=${pct(0.5)} p75=${pct(0.75)} p90=${pct(0.9)} max=${sorted[sorted.length - 1]} avg=${avg(pars).toFixed(1)}`);
console.log(`rejected: avg=${avg(rej).toFixed(2)} max=${Math.max(...rej)} fallbacks=${fallback}`);
console.log(`unique fingerprints=${fingerprints.size}/${days}; order matters (unordered shorter)=${orderMatters}/${days}`);
console.log(samples.join('\n'));
