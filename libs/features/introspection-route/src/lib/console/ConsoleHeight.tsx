import { useRef } from 'react';
import { tv } from '@restate/util-styles';

const TALL_ATTRIBUTE = 'data-tall';
const KEYBOARD_STEP = 24;
const SPACE_ABOVE_RECORD = 176;

const styles = tv({
  slots: {
    separator:
      'group absolute inset-x-0 top-0 z-40 h-2.5 -translate-y-1/2 cursor-row-resize touch-none outline-none',
    line: 'absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-transparent transition-[height,background-color] duration-150 group-hover:h-0.5 group-hover:bg-accent group-hover:delay-600 group-focus-visible:h-0.5 group-focus-visible:bg-accent group-focus-visible:delay-0 group-active:h-0.5 group-active:bg-accent group-active:delay-0',
  },
  variants: {
    isRounded: {
      true: { line: 'inset-x-3' },
      false: { separator: 'group-data-[record-open]/dock:hidden' },
    },
  },
});

interface HeightOptions {
  property: string;
  storageKey: string;
  min: number;
  getDefault: (windowHeight: number) => number;
  getMax: (windowHeight: number) => number;
}

function windowHeight() {
  return typeof window === 'undefined' ? 860 : window.innerHeight;
}

function createHeight({
  property,
  storageKey,
  min,
  getDefault,
  getMax,
}: HeightOptions) {
  let chosen: number | null | undefined;
  let root: HTMLElement | null = null;
  let separator: HTMLElement | null = null;
  let onResize: (() => void) | undefined;

  const defaultHeight = () => Math.round(getDefault(windowHeight()));
  const max = () => Math.max(min, Math.round(getMax(windowHeight())));
  const clamp = (value: number) =>
    Math.round(Math.min(max(), Math.max(min, value)));
  const read = () => {
    try {
      const stored = Number(window.localStorage.getItem(storageKey));
      return stored > 0 ? stored : null;
    } catch {
      return null;
    }
  };
  const get = () => {
    if (chosen === undefined) chosen = read();
    return chosen === null ? defaultHeight() : clamp(chosen);
  };
  const save = () => {
    if (chosen === defaultHeight()) chosen = null;
    try {
      if (!chosen) {
        window.localStorage.removeItem(storageKey);
      } else {
        window.localStorage.setItem(storageKey, String(chosen));
      }
    } catch {
      return;
    }
  };
  const apply = () => {
    root?.style.setProperty(property, `${get()}px`);
    separator?.setAttribute('aria-valuenow', String(get()));
    separator?.setAttribute('aria-valuemax', String(max()));
  };
  const update = () => {
    apply();
    onResize?.();
  };

  return {
    min,
    max,
    attach: (element: HTMLElement | null, onChange?: () => void) => {
      root = element;
      onResize = onChange;
      window.removeEventListener('resize', update);
      if (element) window.addEventListener('resize', update);
      apply();
    },
    attachSeparator: (element: HTMLElement | null) => {
      separator = element;
      apply();
    },
    get,
    set: (next: number) => {
      chosen = clamp(next);
      update();
    },
    reset: () => {
      chosen = null;
      update();
      save();
    },
    save,
  };
}

type ResizableHeight = ReturnType<typeof createHeight>;

function getKeyboardHeight(
  key: string,
  shown: number,
  { min, max }: ResizableHeight,
) {
  switch (key) {
    case 'ArrowUp':
      return shown + KEYBOARD_STEP;
    case 'ArrowDown':
      return shown - KEYBOARD_STEP;
    case 'Home':
      return min;
    case 'End':
      return max();
    default:
      return undefined;
  }
}

export function createConsoleHeight() {
  const height = createHeight({
    property: '--console-body',
    storageKey: 'restate:introspection-console-height',
    min: 120,
    getDefault: (total) => Math.min(300, Math.max(180, total * 0.25)),
    getMax: (total) => total * 0.7,
  });
  let isTall = false;
  let dock: HTMLElement | null = null;

  return {
    ...height,
    attachDock: (element: HTMLElement | null) => {
      dock = element;
      height.attach(element);
      dock?.toggleAttribute(TALL_ATTRIBUTE, isTall);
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
        height.attach(null);
      };
    },
    setTall: (next: boolean) => {
      isTall = next;
      dock?.toggleAttribute(TALL_ATTRIBUTE, isTall);
    },
  };
}

export function createRecordHeight() {
  return createHeight({
    property: '--record-height',
    storageKey: 'restate:introspection-row-height',
    min: 160,
    getDefault: (total) => Math.min(448, total * 0.52),
    getMax: (total) => Math.min(total * 0.8, total - SPACE_ABOVE_RECORD),
  });
}

export type RecordHeight = ReturnType<typeof createRecordHeight>;

export function HeightResizer({
  height,
  controls,
  isRounded = false,
  'aria-label': ariaLabel,
}: {
  height: ResizableHeight;
  controls: string;
  isRounded?: boolean;
  'aria-label': string;
}) {
  const dragRef = useRef<{ y: number; height: number }>(null);
  const s = styles({ isRounded });
  const shown = () =>
    document.getElementById(controls)?.offsetHeight ?? height.get();
  return (
    <div
      ref={height.attachSeparator}
      role="separator"
      tabIndex={0}
      aria-label={ariaLabel}
      aria-controls={controls}
      aria-orientation="horizontal"
      aria-valuemin={height.min}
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
        const next = getKeyboardHeight(event.key, shown(), height);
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
