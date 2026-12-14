import { useRef } from 'react';
import { tv } from '@restate/util-styles';

const HEIGHT_PROPERTY = '--console-body';
const TALL_ATTRIBUTE = 'data-tall';
const STORAGE_KEY = 'restate:introspection-console-height';
const MIN_HEIGHT = 120;
const KEYBOARD_STEP = 24;

const styles = tv({
  slots: {
    separator:
      'group absolute inset-x-0 top-0 z-40 h-2.5 -translate-y-1/2 cursor-row-resize touch-none outline-none group-data-[record-open]/dock:hidden',
    line: 'absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-transparent transition-[height,background-color] duration-150 group-hover:h-0.5 group-hover:bg-accent group-hover:delay-600 group-focus-visible:h-0.5 group-focus-visible:bg-accent group-focus-visible:delay-0 group-active:h-0.5 group-active:bg-accent group-active:delay-0',
  },
});

export interface ConsoleHeightOptions {
  storageKey?: string;
  preferred?: number;
}

function defaultHeight(preferred?: number) {
  if (preferred !== undefined) return preferred;
  if (typeof window === 'undefined') return 220;
  return Math.round(Math.min(300, Math.max(180, window.innerHeight * 0.25)));
}

function maxHeight() {
  if (typeof window === 'undefined') return 600;
  return Math.max(MIN_HEIGHT, Math.round(window.innerHeight * 0.7));
}

function clampHeight(height: number) {
  return Math.round(Math.min(maxHeight(), Math.max(MIN_HEIGHT, height)));
}

function readHeight({
  storageKey = STORAGE_KEY,
  preferred,
}: ConsoleHeightOptions) {
  try {
    const stored = Number(window.localStorage.getItem(storageKey));
    return stored > 0 ? clampHeight(stored) : defaultHeight(preferred);
  } catch {
    return defaultHeight(preferred);
  }
}

function saveHeight(
  height: number,
  { storageKey = STORAGE_KEY, preferred }: ConsoleHeightOptions,
) {
  try {
    if (height === defaultHeight(preferred)) {
      window.localStorage.removeItem(storageKey);
    } else {
      window.localStorage.setItem(storageKey, String(height));
    }
  } catch {
    return;
  }
}

function getKeyboardHeight(key: string, height: number) {
  switch (key) {
    case 'ArrowUp':
      return height + KEYBOARD_STEP;
    case 'ArrowDown':
      return height - KEYBOARD_STEP;
    case 'Home':
      return MIN_HEIGHT;
    case 'End':
      return maxHeight();
    default:
      return undefined;
  }
}

export function createConsoleHeight(options: ConsoleHeightOptions = {}) {
  let height: number | undefined;
  let isTall = false;
  let dock: HTMLElement | null = null;
  let separator: HTMLElement | null = null;

  const apply = () => {
    if (height === undefined) {
      height = readHeight(options);
    }
    dock?.style.setProperty(HEIGHT_PROPERTY, `${height}px`);
    dock?.toggleAttribute(TALL_ATTRIBUTE, isTall);
    separator?.setAttribute('aria-valuenow', String(height));
    separator?.setAttribute('aria-valuemax', String(maxHeight()));
  };

  return {
    attachDock: (element: HTMLElement | null) => {
      dock = element;
      apply();
      const parent = element?.parentElement;
      if (!element || !parent) return;
      const observer = new ResizeObserver(() => {
        parent.style.setProperty(
          '--console-dock-height',
          `${element.offsetHeight}px`,
        );
      });
      observer.observe(element, { box: 'border-box' });
      return () => {
        observer.disconnect();
        parent.style.removeProperty('--console-dock-height');
        dock = null;
      };
    },
    attachSeparator: (element: HTMLElement | null) => {
      separator = element;
      apply();
    },
    get: () => height ?? readHeight(options),
    set: (next: number) => {
      height = clampHeight(next);
      apply();
    },
    reset: () => {
      height = defaultHeight(options.preferred);
      apply();
      saveHeight(height, options);
    },
    save: () => saveHeight(height ?? readHeight(options), options),
    setTall: (next: boolean) => {
      isTall = next;
      apply();
    },
  };
}

export type ConsoleHeight = ReturnType<typeof createConsoleHeight>;

export function ConsoleResizer({
  height,
  controls,
}: {
  height: ConsoleHeight;
  controls: string;
}) {
  const dragRef = useRef<{ y: number; height: number }>(null);
  const s = styles();
  const shown = () =>
    document.getElementById(controls)?.offsetHeight ?? height.get();
  return (
    <div
      ref={height.attachSeparator}
      role="separator"
      tabIndex={0}
      aria-label="Resize the console"
      aria-controls={controls}
      aria-orientation="horizontal"
      aria-valuemin={MIN_HEIGHT}
      title="Drag to resize. Double-click to reset."
      className={s.separator()}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        dragRef.current = { y: event.clientY, height: shown() };
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        const drag = dragRef.current;
        if (!drag) return;
        height.set(drag.height + drag.y - event.clientY);
      }}
      onLostPointerCapture={() => {
        if (dragRef.current) height.save();
        dragRef.current = null;
      }}
      onDoubleClick={height.reset}
      onKeyDown={(event) => {
        const next = getKeyboardHeight(event.key, shown());
        if (next === undefined) return;
        event.preventDefault();
        height.set(next);
        height.save();
      }}
    >
      <div className={s.line()} />
    </div>
  );
}
