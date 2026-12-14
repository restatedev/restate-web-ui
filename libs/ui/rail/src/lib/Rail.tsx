import { useId, useRef, useState, type ReactNode, type Ref } from 'react';
import { tv } from '@restate/util-styles';

const WIDTH_PROPERTY = '--rail-width';
const DEFAULT_STORAGE_KEY = 'restate:rail-width';
const DEFAULT_WIDTH = 256;
const MIN_WIDTH = 208;
const MAX_WIDTH = 416;
const KEYBOARD_STEP = 16;

const styles = tv({
  slots: {
    layout: 'flex min-h-0 flex-1',
    column: 'flex shrink-0 border-r border-default/80 max-md:hidden',
    frame:
      'sticky top-[calc(var(--cp-toolbar-top,0px)+var(--cp-toolbar-height,0px)-var(--cp-toolbar-tuck,0px)-var(--cp-toolbar-tuck,0px))] z-20 flex max-h-[calc(100dvh-var(--cp-toolbar-top,0px)-var(--cp-toolbar-height,0px)+var(--cp-toolbar-tuck,0px)+var(--cp-toolbar-tuck,0px))] w-[var(--rail-width,16rem)] shrink-0 flex-col self-start',
    rail: 'relative flex min-h-0 [scrollbar-width:thin] flex-col gap-3 overflow-x-hidden overflow-y-auto px-2 pt-[calc(0.5rem+var(--cp-toolbar-tuck,0px))] pb-4',
    main: 'min-w-0 flex-1',
    separator:
      'group absolute inset-y-0 right-0 z-10 w-2.5 translate-x-1/2 cursor-col-resize touch-none outline-none',
    line: 'absolute top-0 bottom-0 left-1/2 w-px -translate-x-1/2 bg-transparent transition-[width,background-color] duration-150 group-hover:w-0.5 group-hover:bg-accent group-hover:delay-600 group-focus-visible:w-0.5 group-focus-visible:bg-accent group-focus-visible:delay-0 group-active:w-0.5 group-active:bg-accent group-active:delay-0',
  },
  variants: {
    bottomSpace: {
      true: { main: 'pb-32' },
    },
    side: {
      start: {},
      end: {
        column: 'border-r-0 border-l',
        separator: 'right-auto left-0 -translate-x-1/2',
      },
    },
  },
});

function clampWidth(width: number) {
  return Math.round(Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, width)));
}

function readWidth(storageKey: string) {
  try {
    const stored = Number(window.localStorage.getItem(storageKey));
    return stored > 0 ? clampWidth(stored) : DEFAULT_WIDTH;
  } catch {
    return DEFAULT_WIDTH;
  }
}

function saveWidth(storageKey: string, width: number) {
  try {
    if (width === DEFAULT_WIDTH) {
      window.localStorage.removeItem(storageKey);
    } else {
      window.localStorage.setItem(storageKey, String(width));
    }
  } catch {
    return;
  }
}

function getKeyboardWidth(key: string, width: number, side: RailSide) {
  const grow = side === 'end' ? -KEYBOARD_STEP : KEYBOARD_STEP;
  switch (key) {
    case 'ArrowLeft':
      return width - grow;
    case 'ArrowRight':
      return width + grow;
    case 'Home':
      return MIN_WIDTH;
    case 'End':
      return MAX_WIDTH;
    default:
      return undefined;
  }
}

interface RailWidth {
  frameRef: (element: HTMLElement | null) => void;
  separatorRef: (element: HTMLElement | null) => void;
  getWidth: () => number;
  setWidth: (width: number) => number;
  save: () => void;
}

function createRailWidth(storageKey: string): RailWidth {
  let width: number | undefined;
  let frame: HTMLElement | null = null;
  let separator: HTMLElement | null = null;

  const apply = () => {
    if (width === undefined) {
      width = readWidth(storageKey);
    }
    frame?.style.setProperty(WIDTH_PROPERTY, `${width}px`);
    separator?.setAttribute('aria-valuenow', String(width));
  };

  return {
    frameRef: (element) => {
      frame = element;
      apply();
    },
    separatorRef: (element) => {
      separator = element;
      apply();
    },
    getWidth: () => width ?? readWidth(storageKey),
    setWidth: (nextWidth) => {
      width = clampWidth(nextWidth);
      apply();
      return width;
    },
    save: () => saveWidth(storageKey, width ?? readWidth(storageKey)),
  };
}

function RailResizer({
  rail,
  controls,
  label,
  side,
}: {
  rail: RailWidth;
  controls: string;
  label: string;
  side: RailSide;
}) {
  const dragRef = useRef<{ x: number; width: number }>(null);
  const s = styles({ side });

  return (
    <div
      ref={rail.separatorRef}
      role="separator"
      tabIndex={0}
      aria-label={label}
      aria-controls={controls}
      aria-orientation="vertical"
      aria-valuemin={MIN_WIDTH}
      aria-valuemax={MAX_WIDTH}
      className={s.separator()}
      onPointerDown={(event) => {
        if (event.button !== 0) {
          return;
        }
        event.preventDefault();
        dragRef.current = { x: event.clientX, width: rail.getWidth() };
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        const drag = dragRef.current;
        if (!drag) {
          return;
        }
        const moved = event.clientX - drag.x;
        rail.setWidth(drag.width + (side === 'end' ? -moved : moved));
      }}
      onLostPointerCapture={() => {
        if (dragRef.current) {
          rail.save();
        }
        dragRef.current = null;
      }}
      onDoubleClick={() => {
        rail.setWidth(DEFAULT_WIDTH);
        rail.save();
      }}
      onKeyDown={(event) => {
        const nextWidth = getKeyboardWidth(event.key, rail.getWidth(), side);
        if (nextWidth === undefined) {
          return;
        }
        event.preventDefault();
        rail.setWidth(nextWidth);
        rail.save();
      }}
    >
      <div className={s.line()} />
    </div>
  );
}

export interface RailLayoutProps {
  ref?: Ref<HTMLDivElement>;
  className?: string;
  children: ReactNode;
}

export function RailLayout({ ref, className, children }: RailLayoutProps) {
  return (
    <div ref={ref} className={styles().layout({ className })}>
      {children}
    </div>
  );
}

export type RailSide = 'start' | 'end';

export interface RailProps {
  id?: string;
  'aria-label': string;
  resizeLabel: string;
  widthStorageKey?: string;
  side?: RailSide;
  children: ReactNode;
}

export function Rail({
  id,
  'aria-label': ariaLabel,
  resizeLabel,
  widthStorageKey = DEFAULT_STORAGE_KEY,
  side = 'start',
  children,
}: RailProps) {
  const generatedId = useId();
  const railId = id ?? generatedId;
  const [width] = useState(() => createRailWidth(widthStorageKey));
  const s = styles({ side });
  return (
    <div className={s.column()}>
      <div ref={width.frameRef} className={s.frame()}>
        <aside
          id={railId}
          className={s.rail()}
          aria-label={ariaLabel}
          data-rail-scroll=""
        >
          {children}
        </aside>
        <RailResizer
          rail={width}
          controls={railId}
          label={resizeLabel}
          side={side}
        />
      </div>
    </div>
  );
}

export interface RailMainProps {
  bottomSpace?: boolean;
  children: ReactNode;
}

export function RailMain({ bottomSpace, children }: RailMainProps) {
  return <div className={styles({ bottomSpace }).main()}>{children}</div>;
}
