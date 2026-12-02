import { useRef, useState } from 'react';
import { tv } from '@restate/util-styles';

const WIDTH_PROPERTY = '--invocations-rail-width';
const STORAGE_KEY = 'restate:invocations-rail-width';
const DEFAULT_WIDTH = 256;
const MIN_WIDTH = 208;
const MAX_WIDTH = 416;
const KEYBOARD_STEP = 16;

const styles = tv({
  slots: {
    separator:
      'group absolute inset-y-0 right-0 z-10 w-2.5 translate-x-1/2 cursor-col-resize touch-none outline-none',
    line: 'absolute top-0 bottom-0 left-1/2 w-px -translate-x-1/2 bg-transparent transition-[width,background-color] duration-150 group-hover:w-0.5 group-hover:bg-accent group-hover:delay-1000 group-focus-visible:w-0.5 group-focus-visible:bg-accent group-focus-visible:delay-0 group-active:w-0.5 group-active:bg-accent group-active:delay-0',
  },
});

function clampWidth(width: number) {
  return Math.round(Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, width)));
}

function readWidth() {
  try {
    const stored = Number(window.localStorage.getItem(STORAGE_KEY));
    return stored > 0 ? clampWidth(stored) : DEFAULT_WIDTH;
  } catch {
    return DEFAULT_WIDTH;
  }
}

function saveWidth(width: number) {
  try {
    if (width === DEFAULT_WIDTH) {
      window.localStorage.removeItem(STORAGE_KEY);
    } else {
      window.localStorage.setItem(STORAGE_KEY, String(width));
    }
  } catch {
    return;
  }
}

function getKeyboardWidth(key: string, width: number) {
  switch (key) {
    case 'ArrowLeft':
      return width - KEYBOARD_STEP;
    case 'ArrowRight':
      return width + KEYBOARD_STEP;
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
}

function createRailWidth(): RailWidth {
  let width: number | undefined;
  let frame: HTMLElement | null = null;
  let separator: HTMLElement | null = null;

  const apply = () => {
    if (width === undefined) {
      width = readWidth();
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
    getWidth: () => width ?? readWidth(),
    setWidth: (nextWidth) => {
      width = clampWidth(nextWidth);
      apply();
      return width;
    },
  };
}

export function useRailWidth() {
  const [rail] = useState(createRailWidth);
  return rail;
}

export function RailResizer({
  rail,
  controls,
}: {
  rail: RailWidth;
  controls: string;
}) {
  const dragRef = useRef<{ x: number; width: number }>(null);
  const s = styles();

  return (
    <div
      ref={rail.separatorRef}
      role="separator"
      tabIndex={0}
      aria-label="Resize filters"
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
        rail.setWidth(drag.width + event.clientX - drag.x);
      }}
      onLostPointerCapture={() => {
        if (dragRef.current) {
          saveWidth(rail.getWidth());
        }
        dragRef.current = null;
      }}
      onDoubleClick={() => saveWidth(rail.setWidth(DEFAULT_WIDTH))}
      onKeyDown={(event) => {
        const nextWidth = getKeyboardWidth(event.key, rail.getWidth());
        if (nextWidth === undefined) {
          return;
        }
        event.preventDefault();
        saveWidth(rail.setWidth(nextWidth));
      }}
    >
      <div className={s.line()} />
    </div>
  );
}
