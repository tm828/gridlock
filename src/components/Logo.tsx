/**
 * GRIDLOCK mark: a 3x3 lattice where the lime tiles trace a path from the
 * top-left to the bottom-right corner.
 */
export function LogoMark({ size = 24 }: { size?: number }) {
  const cells: Array<[number, number, boolean]> = [
    [0, 0, true],
    [0, 1, true],
    [0, 2, false],
    [1, 0, false],
    [1, 1, true],
    [1, 2, false],
    [2, 0, false],
    [2, 1, true],
    [2, 2, true],
  ];
  const step = 7.2;
  const size_ = 5.6;
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden focusable="false">
      {cells.map(([r, c, on]) => (
        <rect
          key={`${r}-${c}`}
          x={1.4 + c * step}
          y={1.4 + r * step}
          width={size_}
          height={size_}
          rx={1.5}
          fill={on ? 'var(--color-lime)' : 'rgba(236,235,226,0.16)'}
        />
      ))}
    </svg>
  );
}

export function WordmarkLockup({ compact = false }: { compact?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2.5">
      <LogoMark size={compact ? 22 : 26} />
      <span
        className="font-black uppercase leading-none"
        style={{ letterSpacing: '0.015em', fontSize: compact ? '0.95rem' : '1.05rem' }}
      >
        Gridlock
      </span>
    </span>
  );
}
