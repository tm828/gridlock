import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import { DIRECTION_DELTAS, currentCell, type Direction, type GameState } from '../game/engine';
import { CHECKPOINT_COUNT, colOf, rowOf, type Cell, type Puzzle } from '../game/types';
import { ExitIcon } from './Icons';

interface BoardProps {
  puzzle: Puzzle;
  state: GameState;
  interactive: boolean;
  onCellTap: (cell: Cell) => void;
  onSwipe: (direction: Direction) => void;
}

interface Bump {
  cell: Cell;
  nonce: number;
  x: number;
  y: number;
}

interface PointerStart {
  id: number;
  x: number;
  y: number;
  t: number;
}

const SWIPE_THRESHOLD = 24;

/**
 * The 9x9 maze board. Cells are laid out in a CSS grid; the player is an
 * absolutely positioned token that slides between cells via a transform
 * transition, so movement stays smooth even on low-end phones.
 */
export function Board({ puzzle, state, interactive, onCellTap, onSwipe }: BoardProps) {
  const player = currentCell(state);
  const won = state.status === 'won';
  const exitOpen = state.collected >= CHECKPOINT_COUNT;

  const [bump, setBump] = useState<Bump | null>(null);
  const pointerStart = useRef<PointerStart | null>(null);
  /** Set when the last pointer gesture was a swipe, so its trailing click is ignored. */
  const suppressClick = useRef(false);

  const checkpointByCell = useMemo(() => {
    const map = new Map<Cell, number>();
    puzzle.checkpoints.forEach((cell, index) => map.set(cell, index));
    return map;
  }, [puzzle]);

  const trail = useMemo(() => new Set(state.path), [state.path]);

  /* Give tactile feedback for blocked moves and for a locked exit. */
  useEffect(() => {
    const event = state.event;
    if (event.type === 'blocked' && event.cell !== undefined) {
      const delta = DIRECTION_DELTAS[event.direction];
      setBump({ cell: event.cell, nonce: state.nonce, x: delta.dc * 3, y: delta.dr * 3 });
    } else if (event.type === 'exit-locked') {
      const delta = DIRECTION_DELTAS[event.direction];
      setBump({ cell: event.cell, nonce: state.nonce, x: delta.dc * 3, y: delta.dr * 3 });
    } else if (event.type === 'moved' || event.type === 'checkpoint' || event.type === 'won' || event.type === 'undo') {
      setBump(null);
    }
  }, [state.nonce, state.event]);

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    // A new gesture always clears any stale swipe suppression.
    suppressClick.current = false;
    if (!interactive) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    pointerStart.current = { id: e.pointerId, x: e.clientX, y: e.clientY, t: Date.now() };
  };

  const handlePointerUp = (e: PointerEvent<HTMLDivElement>) => {
    const start = pointerStart.current;
    pointerStart.current = null;
    if (!start || start.id !== e.pointerId || !interactive) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    const absX = Math.abs(dx);
    const absY = Math.abs(dy);
    if (Math.max(absX, absY) < SWIPE_THRESHOLD) return;
    // Only the click trailing this same gesture is swallowed — a tap that
    // follows immediately afterwards must still work.
    suppressClick.current = true;
    if (absX > absY) onSwipe(dx > 0 ? 'right' : 'left');
    else onSwipe(dy > 0 ? 'down' : 'up');
  };

  const handleCellClick = (cell: Cell) => {
    if (!interactive) return;
    // A swipe gesture also ends in a click on some browsers — ignore just that one.
    if (suppressClick.current) {
      suppressClick.current = false;
      return;
    }
    onCellTap(cell);
  };

  const exitRow = rowOf(puzzle.exit);
  const exitCol = colOf(puzzle.exit);
  const playerStyle = {
    '--row': rowOf(player),
    '--col': colOf(player),
  } as CSSProperties;

  return (
    <div
      className={`board${won ? ' board--won' : ''}`}
      data-testid="board"
      role="group"
      aria-label="Maze. Move with the arrow keys, W A S D, or by tapping a neighbouring tile."
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUp}
      onPointerCancel={() => {
        pointerStart.current = null;
      }}
    >
      {puzzle.walls.map((isWall, cell) => {
        const row = rowOf(cell);
        const col = colOf(cell);

        if (isWall) {
          const bumped = bump?.cell === cell;
          return (
            <div
              key={cell}
              className={`cell cell--wall${bumped ? ' cell--bump' : ''}`}
              data-cell={cell}
              data-wall="true"
              aria-hidden="true"
              style={bumped ? ({ '--bx': `${bump.x}px`, '--by': `${bump.y}px` } as CSSProperties) : undefined}
              onAnimationEnd={(e) => {
                if (e.target === e.currentTarget && bumped) setBump(null);
              }}
            />
          );
        }

        const checkpointIndex = checkpointByCell.get(cell);
        const isExit = cell === puzzle.exit;
        const isStart = cell === puzzle.start;
        const isPlayer = cell === player;
        const onTrail = trail.has(cell) && !isPlayer;
        const collected = checkpointIndex !== undefined && state.collected > checkpointIndex;
        const isNext = checkpointIndex !== undefined && state.collected === checkpointIndex;
        const bumped = bump?.cell === cell;
        const wave = Math.abs(row - exitRow) + Math.abs(col - exitCol);

        const classes = [
          'cell',
          'cell--open',
          onTrail ? 'cell--trail' : '',
          collected ? 'cell--done' : '',
          isExit && exitOpen ? 'cell--exit-open' : '',
          bumped ? 'cell--bump' : '',
        ]
          .filter(Boolean)
          .join(' ');

        const label = isExit
          ? exitOpen
            ? 'Exit, unlocked'
            : 'Exit, locked until three checkpoints are collected'
          : checkpointIndex !== undefined
            ? `Checkpoint ${checkpointIndex + 1}, ${collected ? 'collected' : isNext ? 'next' : 'not yet available'}`
            : isStart
              ? 'Start'
              : 'Open passage';

        return (
          <button
            key={cell}
            type="button"
            tabIndex={-1}
            data-cell={cell}
            data-wall="false"
            className={classes}
            aria-label={label}
            style={{ '--wave': wave, '--bx': `${bump?.x ?? 0}px`, '--by': `${bump?.y ?? 0}px` } as CSSProperties}
            onClick={() => handleCellClick(cell)}
            onAnimationEnd={(e) => {
              if (e.target === e.currentTarget && bumped) setBump(null);
            }}
          >
            {isStart && !isPlayer && <span className="start-dot" aria-hidden="true" />}
            {checkpointIndex !== undefined && (
              <span
                className="cp"
                data-state={collected ? 'done' : isNext ? 'next' : 'locked'}
                aria-hidden="true"
              >
                {checkpointIndex + 1}
              </span>
            )}
            {isExit && (
              <span className="exit" data-open={exitOpen} aria-hidden="true">
                <ExitIcon />
              </span>
            )}
          </button>
        );
      })}

      <div
        className={`player${won ? ' player--won' : ''}`}
        data-testid="player"
        style={playerStyle}
        aria-hidden="true"
      />
    </div>
  );
}
