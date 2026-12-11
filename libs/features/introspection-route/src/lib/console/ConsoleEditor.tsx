import {
  lazy,
  Suspense,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { editorColors } from '@restate/ui-editor';
import { ErrorBoundary } from '@restate/ui-error';
import { Spinner } from '@restate/ui-loading';
import { useHydrated } from '@restate/util-remix';
import { tv } from '@restate/util-styles';
import type { SchemaTable } from './schema';
import type { ConsoleEditorHandle, EditorMark, RunTarget } from './editorTypes';

const ClientConsoleEditor = lazy(() =>
  import('./.client/ConsoleEditor').then((module) => ({
    default: module.ConsoleEditor,
  })),
);

const styles = tv({
  slots: {
    root: 'relative',
    loadingBox: '',
    frame:
      'overflow-hidden rounded-lg border border-inset bg-inset shadow-[inset_0_1px_2px_0px_var(--box-shadow-color-inset)] focus-within:outline-2 focus-within:outline-focus [&_.monaco-scrollable-element>.scrollbar>.slider]:rounded-full',
    body: '',
    footer: 'flex min-w-0 items-center gap-3 px-2 pt-1 pb-2',
    loading: 'flex items-center gap-1.5 px-3 text-sm text-muted',
    grip: 'group absolute inset-x-0 -bottom-2 z-10 flex h-4 cursor-row-resize touch-none items-center justify-center outline-none',
    gripLine:
      'h-1 w-10 rounded-full bg-transparent transition group-hover:bg-tint-strong group-focus-visible:bg-accent',
  },
  variants: {
    surface: {
      default: {},
      inverse: {
        frame:
          'rounded-none border-0 bg-transparent shadow-none focus-within:outline-0',
        loading: 'text-inverse-muted',
      },
      card: {
        frame:
          'rounded-xl border-default bg-surface pt-2 shadow-xs focus-within:border-strong focus-within:outline-0',
      },
      flat: {
        frame:
          'rounded-none border-0 bg-surface pt-2 shadow-none focus-within:outline-0',
      },
    },
    isCollapsed: {
      true: { body: 'hidden' },
      false: {},
    },
    fill: {
      true: {
        root: 'flex min-h-0 flex-1 flex-col',
        frame: 'flex min-h-0 flex-1 flex-col',
        body: 'min-h-0 flex-1',
        loadingBox: 'h-full',
      },
      false: {},
    },
  },
  compoundVariants: [
    {
      surface: 'card',
      isCollapsed: true,
      className: { frame: 'pt-0', footer: 'pt-2' },
    },
  ],
  defaultVariants: { surface: 'default' },
});

const MIN_FIXED = 96;
const MAX_FIXED = 900;

function readHeight(key?: string) {
  if (!key || typeof localStorage === 'undefined') return undefined;
  const value = Number(localStorage.getItem(key));
  return value > 0 ? value : undefined;
}

function saveHeight(key: string, value?: number) {
  try {
    if (value === undefined) localStorage.removeItem(key);
    else localStorage.setItem(key, String(Math.round(value)));
  } catch {
    return;
  }
}

export interface ConsoleEditorProps {
  defaultValue: string;
  onChange?: (value: string) => void;
  onRun?: (target: RunTarget) => void;
  onTargetChange?: (target: RunTarget | undefined) => void;
  onFocus?: () => void;
  handleRef?: RefObject<ConsoleEditorHandle | null>;
  schema: SchemaTable[];
  mark?: EditorMark;
  minHeight?: number;
  maxHeight?: number;
  heightStorageKey?: string;
  surface?: 'default' | 'inverse' | 'card' | 'flat';
  footer?: ReactNode;
  isCollapsed?: boolean;
  fill?: boolean;
  lineNumbers?: boolean;
  fontSize?: number;
  placeholder?: string;
  ariaLabel?: string;
  autoFocus?: boolean;
  className?: string;
}

export function ConsoleEditor({
  minHeight = 160,
  maxHeight = 420,
  heightStorageKey,
  surface,
  footer,
  isCollapsed = false,
  fill = false,
  className,
  ariaLabel = 'SQL editor',
  ...props
}: ConsoleEditorProps) {
  const hydrated = useHydrated();
  const [fixedHeight, setFixedHeight] = useState(() =>
    readHeight(heightStorageKey),
  );
  const s = styles({ surface, isCollapsed, fill });
  const loading = (
    <div
      className={s.loading({ className: s.loadingBox() })}
      style={fill ? undefined : { height: minHeight }}
    >
      <Spinner size="sm" />
      Loading editor…
    </div>
  );

  const startDrag = (event: PointerEvent<HTMLDivElement>) => {
    const frame = event.currentTarget.parentElement?.querySelector<HTMLElement>(
      '[data-console-editor-frame]',
    );
    if (!frame) return;
    event.preventDefault();
    const startY = event.clientY;
    const startHeight = frame.getBoundingClientRect().height;
    const target = event.currentTarget;
    target.setPointerCapture(event.pointerId);
    let latest = startHeight;
    const move = (moveEvent: globalThis.PointerEvent) => {
      latest = Math.min(
        MAX_FIXED,
        Math.max(MIN_FIXED, startHeight + moveEvent.clientY - startY),
      );
      setFixedHeight(latest);
    };
    const end = () => {
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', end);
      target.removeEventListener('pointercancel', end);
      if (heightStorageKey) saveHeight(heightStorageKey, latest);
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', end);
    target.addEventListener('pointercancel', end);
  };

  const onGripKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
    event.preventDefault();
    const frame = event.currentTarget.parentElement?.querySelector<HTMLElement>(
      '[data-console-editor-frame]',
    );
    const current =
      fixedHeight ?? frame?.getBoundingClientRect().height ?? minHeight;
    const next = Math.min(
      MAX_FIXED,
      Math.max(MIN_FIXED, current + (event.key === 'ArrowDown' ? 24 : -24)),
    );
    setFixedHeight(next);
    if (heightStorageKey) saveHeight(heightStorageKey, next);
  };

  return (
    <div className={s.root({ className })}>
      <div
        data-console-editor-frame=""
        className={s.frame({
          className: editorColors({
            surface: surface === 'inverse' ? 'inverse' : 'default',
          }),
        })}
      >
        <div className={s.body()}>
          {hydrated ? (
            <ErrorBoundary
              fallback={
                <div className={s.loading()} style={{ height: minHeight }}>
                  Couldn’t load the editor. Reload the page to try again.
                </div>
              }
            >
              <Suspense fallback={loading}>
                <ClientConsoleEditor
                  {...props}
                  ariaLabel={ariaLabel}
                  minHeight={minHeight}
                  maxHeight={maxHeight}
                  fixedHeight={fixedHeight}
                  fill={fill}
                />
              </Suspense>
            </ErrorBoundary>
          ) : (
            loading
          )}
        </div>
        {footer && <div className={s.footer()}>{footer}</div>}
      </div>
      {heightStorageKey && (
        <div
          role="separator"
          aria-orientation="horizontal"
          aria-label="Resize the editor"
          aria-valuenow={fixedHeight ? Math.round(fixedHeight) : undefined}
          tabIndex={0}
          className={s.grip()}
          onPointerDown={startDrag}
          onKeyDown={onGripKey}
          onDoubleClick={() => {
            setFixedHeight(undefined);
            saveHeight(heightStorageKey, undefined);
          }}
          title="Drag to resize. Double-click to fit the query."
        >
          <span className={s.gripLine()} />
        </div>
      )}
    </div>
  );
}
