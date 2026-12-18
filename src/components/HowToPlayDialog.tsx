import { Dialog } from './Dialog';

interface HowToPlayDialogProps {
  onClose: () => void;
  /** Set on the game screen so the copy mentions "Restart run" and the current controls. */
  inGame?: boolean;
}

const STEPS: Array<{ title: string; body: string }> = [
  {
    title: 'Move through open passages',
    body: 'Start on the tile with the dot. Step onto any connected tile — tap it, swipe, use the pad on touch screens, or press the arrow keys / W A S D.',
  },
  {
    title: 'Collect 1 → 2 → 3, in order',
    body: 'Checkpoints only count in sequence. Stepping on checkpoint 2 early does nothing until checkpoint 1 is collected.',
  },
  {
    title: 'Then reach the exit',
    body: 'The exit stays locked until all three checkpoints are collected. Once it turns lime, step onto it to finish.',
  },
  {
    title: 'Every move counts',
    body: 'Backtracking costs moves. Undo steps you back a tile but does not refund the move. The timer starts on your first move and stops when you finish.',
  },
  {
    title: 'Beat PAR',
    body: 'PAR is the shortest possible route through all three checkpoints. Finish in exactly PAR moves for a perfect run. Everyone gets the same maze until 00:00 UTC.',
  },
];

export function HowToPlayDialog({ onClose, inGame = false }: HowToPlayDialogProps) {
  return (
    <Dialog title="How to play" onClose={onClose}>
      <ol className="flex flex-col gap-4">
        {STEPS.map((step, index) => (
          <li key={step.title} className="flex gap-3.5">
            <span
              className="num mt-0.5 flex h-6 w-6 flex-none items-center justify-center rounded-full border border-line-strong text-[0.7rem] text-bone"
              aria-hidden="true"
            >
              {index + 1}
            </span>
            <div>
              <h3 className="text-[0.95rem] font-semibold leading-snug text-bone">{step.title}</h3>
              <p className="mt-0.5 text-sm leading-relaxed text-ash">{step.body}</p>
            </div>
          </li>
        ))}
      </ol>

      <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
        <p className="font-mono text-[10.5px] uppercase tracking-[0.14em] text-dim">
          {inGame ? 'Z undo · R restart' : 'One maze. Everyone. Every day.'}
        </p>
        <button type="button" className="btn btn-secondary h-11" onClick={onClose}>
          Got it
        </button>
      </div>
    </Dialog>
  );
}
