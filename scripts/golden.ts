import { generatePuzzleForDateKey } from '../src/game/puzzle';
import { createRng, seedForDate } from '../src/game/seed';

console.log('seed 2026-12-17 =', seedForDate('2026-12-17'));
console.log('seed 2026-12-18 =', seedForDate('2026-12-18'));
const r = createRng(1);
console.log('rng(1).next() =', r.next(), 'int(1000) =', createRng(1).int(1000));
const p = generatePuzzleForDateKey('2026-12-17');
console.log(JSON.stringify(p));
console.log('walls bitmap:');
for (let row = 0; row < 9; row++) {
  let line = '';
  for (let col = 0; col < 9; col++) line += p.walls[row * 9 + col] ? '#' : '.';
  console.log(line);
}
console.log('start', p.start, 'exit', p.exit, 'cp', p.checkpoints, 'par', p.par, 'loops', p.loops, 'attempts', p.attempts);
