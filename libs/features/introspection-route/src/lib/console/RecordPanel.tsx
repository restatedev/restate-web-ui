import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { Input as AriaInput, SearchField } from 'react-aria-components';
import { Button } from '@restate/ui-button';
import { Copy, copyToClipboard } from '@restate/ui-copy';
import { Icon, IconName } from '@restate/ui-icons';
import {
  showErrorNotification,
  showSuccessNotification,
} from '@restate/ui-notification';
import { HoverTooltip } from '@restate/ui-tooltip';
import { formatNumber } from '@restate/util-intl';
import { tv } from '@restate/util-styles';
import {
  createRecordHeight,
  HeightResizer,
  type RecordHeight,
} from './ConsoleHeight';
import { RowHighlight } from './Results';
import { FieldValue, INVOCATION_ID } from './FieldValue';
import type { RunOutcome } from './run';

const EXIT_MS = 140;
const RESULTS_AREA = '[data-console-results-area]';
const RECORD_SPACE = '--record-space';
const FILTER_FROM = 13;
const RECORD_OPEN = 'data-record-open';

const styles = tv({
  slots: {
    root: '@container/record pointer-events-auto absolute inset-x-0 bottom-0 z-20 flex h-[var(--record-height,min(28rem,52dvh))] max-h-[85dvh] flex-col rounded-t-xl border-x border-t border-default bg-surface shadow-[0_-12px_32px_-20px_--theme(--box-shadow-color-default/30%)] transition-none outline-none',
    head: 'flex h-11 shrink-0 items-center gap-1 rounded-t-[calc(var(--radius-xl)-1px)] border-b border-default bg-subtle pr-2 pl-3',
    title:
      'ml-1.5 shrink-0 text-sm font-medium whitespace-nowrap text-primary tabular-nums',
    total: 'font-normal text-muted',
    spacer: 'min-w-0 flex-1',
    copy: 'ml-2 shrink-0 whitespace-nowrap',
    body: 'min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-2',
    filterField:
      'mx-1.5 flex h-7 w-52 min-w-0 shrink items-center rounded-lg border-[0.5px] border-tint-subtle bg-tint-subtle text-primary shadow-[inset_0_1px_0px_0px_--theme(--box-shadow-color-default/3%)] has-[input[data-focused=true]]:border-accent-strong has-[input[data-focused=true]]:ring-1 has-[input[data-focused=true]]:ring-focus',
    filterIcon: 'ml-2 h-3.5 w-3.5 shrink-0 text-muted',
    filterInput:
      'h-6.5 min-h-6.5 w-full min-w-0 border-0 bg-transparent py-0.5 pr-1 pl-1.5 text-0.5xs text-ellipsis text-current shadow-none outline-none placeholder:text-muted focus:border-0 focus:ring-0 focus:outline-none [&::-webkit-search-cancel-button]:hidden [&::-webkit-search-decoration]:hidden',
    filterClear:
      'mr-0.5 flex h-5 w-5 shrink-0 rounded-md p-0 text-subtle shadow-none hover:bg-muted hover:text-tertiary pressed:bg-emphasis',
    fields:
      'grid grid-cols-[minmax(7rem,max-content)_minmax(0,1fr)_auto] gap-x-6 pt-1 @max-lg/record:grid-cols-[minmax(0,1fr)_auto] @max-lg/record:gap-x-2',
    field:
      'group col-span-full grid grid-cols-subgrid items-baseline rounded-lg px-2 hover:bg-tint-subtle',
    name: 'max-w-56 py-1.5 font-mono text-2xs leading-5 [overflow-wrap:anywhere] text-muted @max-lg/record:col-span-full @max-lg/record:max-w-none @max-lg/record:pb-0',
    value:
      'min-w-0 py-1.5 text-xs leading-5 [overflow-wrap:anywhere] text-primary @max-lg/record:pt-0',
    actions:
      'flex items-center gap-0.5 self-start justify-self-end pt-1 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100',
    none: 'col-span-full px-2 py-3 text-xs text-muted',
  },
  variants: {
    hasFilters: { true: { total: '@max-md/record:hidden' }, false: {} },
    isClosing: {
      true: {
        root: 'origin-bottom duration-150 ease-in animate-out fade-out fill-mode-forwards zoom-out-[0.98]',
      },
      false: {
        root: 'origin-bottom duration-200 ease-out animate-in fade-in zoom-in-[0.98]',
      },
    },
  },
});

export interface OpenRecord {
  outcome: RunOutcome;
  index: number;
  isClosing: boolean;
}

export function createRecordStore() {
  let current: OpenRecord | null = null;
  const listeners = new Set<() => void>();
  const set = (next: OpenRecord | null) => {
    current = next;
    for (const listener of listeners) listener();
  };
  return {
    get: () => current,
    isOpen: (outcome: RunOutcome, index: number) =>
      current !== null &&
      !current.isClosing &&
      current.outcome === outcome &&
      current.index === index,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    open: (outcome: RunOutcome, index: number) =>
      set({ outcome, index, isClosing: false }),
    move: (index: number) => {
      if (current) set({ ...current, index, isClosing: false });
    },
    close: () => {
      if (current && !current.isClosing) set({ ...current, isClosing: true });
    },
    clear: () => {
      if (current) set(null);
    },
  };
}

export type RecordStore = ReturnType<typeof createRecordStore>;

const TYPING_TARGET =
  '.monaco-editor, input:not([type=checkbox]):not([type=radio]), textarea, [contenteditable=true], [role=menu], [role=listbox]';

function isTyping(target: EventTarget | null) {
  return (
    target instanceof HTMLElement && Boolean(target.closest(TYPING_TARGET))
  );
}

function isInside(panel: HTMLElement | null, target: EventTarget | null) {
  return target instanceof Node && Boolean(panel?.contains(target));
}

function isCovered(panel: HTMLElement | null) {
  return Boolean(panel?.closest('[aria-hidden=true], [inert]'));
}

function reserveSpace(panel: HTMLElement) {
  const dock = panel.offsetParent;
  const area = document.querySelector<HTMLElement>(RESULTS_AREA);
  if (!(dock instanceof HTMLElement) || !area) return;
  const extra = Math.max(0, panel.offsetHeight - dock.offsetHeight);
  area.style.setProperty(RECORD_SPACE, `${extra}px`);
}

function releaseSpace() {
  const area = document.querySelector<HTMLElement>(RESULTS_AREA);
  if (!area) return;
  const extra = parseFloat(area.style.getPropertyValue(RECORD_SPACE)) || 0;
  const below =
    document.documentElement.scrollHeight -
    (window.scrollY + window.innerHeight);
  if (below >= extra) area.style.removeProperty(RECORD_SPACE);
}

function getRowBounds(index: number) {
  const row = document.querySelector(`[data-console-row="${index}"]`);
  if (!row) return null;
  const header = document.querySelector(
    '[data-console-results] [role="columnheader"]',
  );
  const { top, bottom, height } = row.getBoundingClientRect();
  const headerBottom = header?.getBoundingClientRect().bottom ?? 0;
  return { top, bottom, height, headerBottom };
}

interface PanelView {
  top: number;
  scrollY: number;
  windowHeight: number;
}

function getPanelView(panel: HTMLElement): PanelView {
  return {
    top: getPanelTop(panel),
    scrollY: window.scrollY,
    windowHeight: window.innerHeight,
  };
}

function wasRowShown(index: number, { top, scrollY }: PanelView) {
  const row = getRowBounds(index);
  if (!row) return false;
  const scrolled = window.scrollY - scrollY;
  return row.bottom + scrolled > row.headerBottom && row.top + scrolled < top;
}

export function revealRow(index: number, above: number, smooth: boolean) {
  const row = getRowBounds(index);
  if (!row) return;
  const bottom = above - 8;
  const top = Math.min(row.headerBottom + 8, bottom - row.height);
  const delta =
    row.bottom > bottom
      ? row.bottom - bottom
      : row.top < top
        ? row.top - top
        : 0;
  if (delta !== 0) {
    window.scrollBy({ top: delta, behavior: smooth ? 'smooth' : 'instant' });
  }
}

function getPanelTop(panel: HTMLElement) {
  const dock = panel.offsetParent;
  return dock
    ? dock.getBoundingClientRect().bottom - panel.offsetHeight
    : window.innerHeight;
}

function isEmptyValue(value: unknown) {
  return value === null || value === undefined || value === '';
}

function copyText(value: unknown) {
  if (typeof value === 'string') return value;
  if (typeof value === 'object') return JSON.stringify(value, null, 2);
  return String(value);
}

function journalQuery(id: string) {
  return `SELECT index, entry_type, name, completed, invoked_target, appended_at\nFROM sys_journal\nWHERE id = '${id}'\nORDER BY index`;
}

function FieldFilter({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  const s = styles({ isClosing: false });
  return (
    <SearchField
      aria-label="Find a field or value"
      value={value}
      onChange={onChange}
      className={s.filterField()}
    >
      <Icon name={IconName.Search} className={s.filterIcon()} />
      <AriaInput
        placeholder="Find a field or value"
        className={s.filterInput()}
      />
      {value && (
        <Button
          type="button"
          variant="icon"
          aria-label="Clear search"
          className={s.filterClear()}
          onClick={() => onChange('')}
        >
          <Icon name={IconName.X} size="sm" />
        </Button>
      )}
    </SearchField>
  );
}

function RecordPanel({
  outcome,
  index,
  isClosing,
  height,
  onIndex,
  onClose,
  onQuery,
}: {
  outcome: RunOutcome;
  index: number;
  isClosing: boolean;
  height: RecordHeight;
  onIndex: (index: number, isKeyboard?: boolean) => void;
  onClose: () => void;
  onQuery?: (sql: string) => void;
}) {
  const id = useId();
  const ref = useRef<HTMLElement>(null);
  const isFirst = useRef(true);
  const view = useRef<PanelView>({ top: 0, scrollY: 0, windowHeight: 0 });
  const [filter, setFilter] = useState('');
  const row = outcome.rows[index];
  const count = outcome.rows.length;
  const hasFilters = outcome.columns.length >= FILTER_FROM;
  const s = styles({ isClosing });
  const needle = hasFilters ? filter.trim().toLowerCase() : '';
  const fields = row
    ? outcome.columns.filter((column) => {
        const value = row[column];
        if (!needle) return true;
        return (
          column.toLowerCase().includes(needle) ||
          (typeof value === 'string' && value.toLowerCase().includes(needle))
        );
      })
    : [];
  const latest = useRef({ index, count, onIndex, onClose });
  useLayoutEffect(() => {
    latest.current = { index, count, onIndex, onClose };
  });

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey) return;
      if (event.altKey || isCovered(ref.current)) return;
      const { index, count, onIndex, onClose } = latest.current;
      if (event.key === 'Escape') {
        if (isTyping(event.target) && !isInside(ref.current, event.target)) {
          return;
        }
        event.preventDefault();
        onClose();
      } else if (isTyping(event.target)) {
        return;
      } else if (event.key === 'ArrowUp' && index > 0) {
        event.preventDefault();
        onIndex(index - 1, true);
      } else if (event.key === 'ArrowDown' && index < count - 1) {
        event.preventDefault();
        onIndex(index + 1, true);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  useLayoutEffect(() => {
    const dock = ref.current?.offsetParent;
    if (isClosing || !(dock instanceof HTMLElement)) return;
    dock.setAttribute(RECORD_OPEN, '');
    return () => {
      dock.removeAttribute(RECORD_OPEN);
    };
  }, [isClosing]);

  useLayoutEffect(() => {
    const panel = ref.current;
    if (!panel) return;
    height.attach(panel, () => {
      const { index } = latest.current;
      const wasShown = wasRowShown(index, view.current);
      reserveSpace(panel);
      if (wasShown) revealRow(index, getPanelTop(panel), false);
      view.current = getPanelView(panel);
    });
    reserveSpace(panel);
    const onScroll = () => {
      const isResizePending = window.innerHeight !== view.current.windowHeight;
      if (!isResizePending) view.current.scrollY = window.scrollY;
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      height.attach(null);
      releaseSpace();
    };
  }, [height]);

  useLayoutEffect(() => {
    const panel = ref.current;
    if (!panel) return;
    revealRow(index, getPanelTop(panel), isFirst.current);
    view.current = getPanelView(panel);
    isFirst.current = false;
  }, [index]);

  useEffect(() => {
    if (!ref.current?.contains(document.activeElement)) {
      ref.current?.focus({ preventScroll: true });
    }
  }, [index]);

  if (!row) return null;
  return (
    <section
      ref={ref}
      id={id}
      tabIndex={-1}
      className={s.root()}
      aria-label={`Row ${index + 1} of ${count}`}
    >
      <HeightResizer
        height={height}
        controls={id}
        isRounded
        aria-label="Resize the row"
      />
      <div className={s.head()}>
        <HoverTooltip content="Close (Esc)">
          <Button
            variant="icon"
            size="sm"
            aria-label="Close row"
            onClick={onClose}
          >
            <Icon name={IconName.X} size="sm" />
          </Button>
        </HoverTooltip>
        <h2 className={s.title()}>
          Row {formatNumber(index + 1)}{' '}
          <span className={s.total({ hasFilters })}>
            of {formatNumber(count)}
          </span>
        </h2>
        <span className={s.spacer()} />
        {hasFilters && <FieldFilter value={filter} onChange={setFilter} />}
        <HoverTooltip content="Previous row (↑)">
          <Button
            variant="icon"
            size="sm"
            aria-label="Previous row"
            disabled={index <= 0}
            onClick={() => onIndex(index - 1)}
          >
            <Icon name={IconName.ChevronUp} size="sm" />
          </Button>
        </HoverTooltip>
        <HoverTooltip content="Next row (↓)">
          <Button
            variant="icon"
            size="sm"
            aria-label="Next row"
            disabled={index >= count - 1}
            onClick={() => onIndex(index + 1)}
          >
            <Icon name={IconName.ChevronDown} size="sm" />
          </Button>
        </HoverTooltip>
        <Button
          variant="secondary"
          size="xs"
          className={s.copy()}
          onClick={() => {
            void copyToClipboard(JSON.stringify(row, null, 2)).then(
              () => showSuccessNotification('Copied the row as JSON'),
              () => showErrorNotification('Couldn’t copy the row'),
            );
          }}
        >
          Copy as JSON
        </Button>
      </div>
      <div className={s.body()}>
        <dl className={s.fields()}>
          {fields.map((column) => {
            const value = row[column];
            return (
              <div key={column} className={s.field()}>
                <dt className={s.name()}>{column}</dt>
                <dd className={s.value()}>
                  <FieldValue value={value} />
                </dd>
                <dd className={s.actions()}>
                  {onQuery &&
                    typeof value === 'string' &&
                    INVOCATION_ID.test(value) && (
                      <HoverTooltip content="Query this invocation’s journal">
                        <Button
                          variant="ghost"
                          size="xs"
                          onClick={() => onQuery(journalQuery(value))}
                        >
                          Journal
                        </Button>
                      </HoverTooltip>
                    )}
                  {!isEmptyValue(value) && (
                    <HoverTooltip content={`Copy ${column}`}>
                      <Copy copyText={copyText(value)} size="xs" />
                    </HoverTooltip>
                  )}
                </dd>
              </div>
            );
          })}
          {fields.length === 0 && needle && (
            <p className={s.none()}>
              No field or value matches “{filter.trim()}”
            </p>
          )}
        </dl>
      </div>
    </section>
  );
}

export function RecordLayer({
  store,
  shown,
  onClosed,
  onQuery,
}: {
  store: RecordStore;
  shown: RunOutcome | undefined;
  onClosed?: (index: number) => void;
  onQuery?: (sql: string) => void;
}) {
  const record = useSyncExternalStore(store.subscribe, store.get, store.get);
  const [height] = useState(createRecordHeight);
  const [isKeyboard, setIsKeyboard] = useState(false);
  useEffect(() => {
    if (!isKeyboard) return;
    const reset = () => setIsKeyboard(false);
    document.addEventListener('pointermove', reset, { once: true });
    return () => document.removeEventListener('pointermove', reset);
  }, [isKeyboard]);
  const onClosedRef = useRef(onClosed);
  useLayoutEffect(() => {
    onClosedRef.current = onClosed;
  });
  const isClosing = record?.isClosing ?? false;
  useEffect(() => {
    if (!isClosing) return;
    const timer = window.setTimeout(() => {
      const index = store.get()?.index;
      store.clear();
      if (index !== undefined) onClosedRef.current?.(index);
    }, EXIT_MS);
    return () => window.clearTimeout(timer);
  }, [isClosing, store]);

  if (!record || record.outcome !== shown) return null;
  return (
    <>
      {!record.isClosing && (
        <RowHighlight index={record.index} isKeyboard={isKeyboard} />
      )}
      <RecordPanel
        outcome={record.outcome}
        index={record.index}
        isClosing={record.isClosing}
        height={height}
        onIndex={(next, viaKeyboard = false) => {
          setIsKeyboard(viaKeyboard);
          store.move(next);
        }}
        onClose={store.close}
        onQuery={onQuery}
      />
    </>
  );
}
