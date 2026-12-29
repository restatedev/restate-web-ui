import type { CSSProperties } from 'react';
import { tv } from '@restate/util-styles';

const SIDES = ['top', 'right', 'bottom', 'left'] as const;

const dashStyles = tv({
  slots: {
    root: 'pointer-events-none absolute -inset-px overflow-hidden rounded-md',
    side: 'absolute motion-reduce:animate-none',
  },
  variants: {
    side: {
      top: {
        side: 'top-0 right-0 -left-2 h-px animate-dashRight',
      },
      right: {
        side: '-top-2 right-0 bottom-0 w-px animate-dashDown',
      },
      bottom: {
        side: '-right-2 bottom-0 left-0 h-px animate-dashLeft',
      },
      left: {
        side: 'top-0 -bottom-2 left-0 w-px animate-dashUp',
      },
    },
  },
});

const HORIZONTAL: CSSProperties = {
  backgroundImage:
    'repeating-linear-gradient(90deg, currentColor 0 5px, transparent 5px 8px)',
};
const VERTICAL: CSSProperties = {
  backgroundImage:
    'repeating-linear-gradient(180deg, currentColor 0 5px, transparent 5px 8px)',
};

export function MarchingDashes({ className }: { className?: string }) {
  const { root } = dashStyles();
  return (
    <div className={root({ className })}>
      {SIDES.map((side) => (
        <div
          key={side}
          className={dashStyles({ side }).side()}
          style={side === 'top' || side === 'bottom' ? HORIZONTAL : VERTICAL}
        />
      ))}
    </div>
  );
}
