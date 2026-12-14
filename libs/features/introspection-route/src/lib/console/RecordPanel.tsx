import {
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { Input as AriaInput, SearchField } from 'react-aria-components';
import { Button } from '@restate/ui-button';
import { Copy } from '@restate/ui-copy';
import { Icon, IconName } from '@restate/ui-icons';
import { showSuccessNotification } from '@restate/ui-notification';
import { HoverTooltip } from '@restate/ui-tooltip';
import { formatNumber } from '@restate/util-intl';
import { tv } from '@restate/util-styles';
import { RowHighlight } from './Results';
import { FieldValue } from './FieldValue';
import { textButtonStyles } from './RunControls';
import type { RunOutcome } from './run';

const EXIT_MS = 140;
const RESULTS_AREA = '[data-console-results-area]';
const FILTER_FROM = 13;
const INVOCATION_ID = /^inv_[0-9A-Za-z]+$/;
const RECORD_OPEN = 'data-record-open';

const styles = tv({
  slots: {
    root: 'z-20 flex flex-col overflow-hidden bg-surface outline-none',
    head: 'flex h-11 shrink-0 items-center gap-1 border-b border-default bg-subtle pr-2 pl-2',
    title: 'ml-1.5 text-sm font-medium text-primary tabular-nums',
    total: 'font-normal text-muted',
    spacer: 'flex-1',
    body: 'min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-2',
    filters:
      'sticky top-0 z-10 flex flex-wrap items-center gap-x-4 gap-y-2 bg-surface px-2 pt-2 pb-1.5',
    filterField:
      'flex h-7 w-64 max-w-full min-w-0 shrink-0 items-center rounded-lg border-[0.5px] border-tint-subtle bg-tint-subtle text-primary shadow-[inset_0_1px_0px_0px_--theme(--box-shadow-color-default/3%)] has-[input[data-focused=true]]:border-accent-strong has-[input[data-focused=true]]:ring-1 has-[input[data-focused=true]]:ring-focus',
    filterIcon: 'ml-2 h-3.5 w-3.5 shrink-0 text-muted',
    filterInput:
      'h-6.5 min-h-6.5 w-full min-w-0 border-0 bg-transparent py-0.5 pr-1 pl-1.5 text-0.5xs text-current shadow-none outline-none placeholder:text-muted focus:border-0 focus:ring-0 focus:outline-none [&::-webkit-search-cancel-button]:hidden [&::-webkit-search-decoration]:hidden',
    filterClear:
      'mr-0.5 flex h-5 w-5 shrink-0 rounded-md p-0 text-subtle shadow-none hover:bg-muted hover:text-tertiary pressed:bg-emphasis',
    fields:
      'grid grid-cols-[minmax(7rem,max-content)_minmax(0,1fr)_auto] gap-x-6 pt-1',
    field:
      'group col-span-3 grid grid-cols-subgrid items-baseline rounded-lg px-2 hover:bg-tint-subtle',
    name: 'max-w-56 py-1.5 font-mono text-2xs leading-5 [overflow-wrap:anywhere] text-muted',
    value:
      'min-w-0 py-1.5 text-xs leading-5 [overflow-wrap:anywhere] text-primary',
    actions:
      'flex items-center gap-0.5 self-start justify-self-end pt-1 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100',
    none: 'col-span-3 px-2 py-3 text-xs text-muted',
  },
  variants: {
    placement: {
      dock: {
        root: 'absolute inset-x-0 bottom-0 h-[max(100%,min(28rem,52dvh))] rounded-t-xl border-x border-t border-default shadow-[0_-12px_32px_-20px_--theme(--box-shadow-color-default/30%)]',
      },
      panel: {
        root: '-mx-3 -mt-7 -mb-3 min-h-0 flex-1 bg-transparent',
        head: 'border-default bg-transparent pr-1.5 pl-1.5',
        body: 'px-1',
        fields:
          'grid-cols-[minmax(4.5rem,max-content)_minmax(0,1fr)_auto] gap-x-4',
        name: 'max-w-32',
      },
    },
    isClosing: { true: {}, false: {} },
  },
  compoundVariants: [
    {
      placement: 'dock',
      isClosing: true,
      class: {
        root: 'origin-bottom duration-150 ease-in animate-out fade-out fill-mode-forwards zoom-out-[0.98]',
      },
    },
    {
      placement: 'dock',
      isClosing: false,
      class: {
        root: 'origin-bottom duration-200 ease-out animate-in fade-in zoom-in-[0.98]',
      },
    },
  ],
  defaultVariants: { placement: 'dock' },
});

type RecordPlacement = 'dock' | 'panel';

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
  area.style.paddingBottom = `${extra}px`;
}

function releaseSpace() {
  const area = document.querySelector<HTMLElement>(RESULTS_AREA);
  if (!area?.style.paddingBottom) return;
  const extra = parseFloat(area.style.paddingBottom) || 0;
  const below =
    document.documentElement.scrollHeight -
    (window.scrollY + window.innerHeight);
  if (below >= extra) area.style.paddingBottom = '';
}

function revealRow(
  index: number,
  panel: HTMLElement,
  smooth: boolean,
  placement: RecordPlacement,
) {
  const row = document.querySelector(`[data-console-row="${index}"]`);
  const dock = panel.offsetParent;
  if (!row || !dock) return;
  const rect = row.getBoundingClientRect();
  const header = document.querySelector(
    '[data-console-results] [role="columnheader"]',
  );
  const bottom =
    placement === 'panel'
      ? window.innerHeight - 8
      : dock.getBoundingClientRect().bottom - panel.offsetHeight - 8;
  const top = (header?.getBoundingClientRect().bottom ?? 0) + 8;
  const delta =
    rect.bottom > bottom
      ? rect.bottom - bottom
      : rect.top < top
        ? rect.top - top
        : 0;
  if (delta !== 0) {
    window.scrollBy({ top: delta, behavior: smooth ? 'smooth' : 'instant' });
  }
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
  placement = 'dock',
  onIndex,
  onClose,
  onQuery,
  renderValue,
}: {
  outcome: RunOutcome;
  index: number;
  isClosing: boolean;
  placement?: RecordPlacement;
  onIndex: (index: number, isKeyboard?: boolean) => void;
  onClose: () => void;
  onQuery?: (sql: string) => void;
  renderValue?: RenderRecordValue;
}) {
  const ref = useRef<HTMLElement>(null);
  const isFirst = useRef(true);
  const [filter, setFilter] = useState('');
  const row = outcome.rows[index];
  const count = outcome.rows.length;
  const hasFilters = outcome.columns.length >= FILTER_FROM;
  const s = styles({ isClosing, placement });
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
      releaseSpace();
    };
  }, []);

  useLayoutEffect(() => {
    const dock = ref.current?.offsetParent;
    if (placement === 'panel') return;
    if (isClosing || !(dock instanceof HTMLElement)) return;
    dock.setAttribute(RECORD_OPEN, '');
    return () => {
      dock.removeAttribute(RECORD_OPEN);
    };
  }, [isClosing, placement]);

  useLayoutEffect(() => {
    const panel = ref.current;
    if (!panel) return;
    if (isFirst.current && placement === 'dock') reserveSpace(panel);
    revealRow(index, panel, isFirst.current, placement);
    isFirst.current = false;
  }, [index, placement]);

  useEffect(() => {
    if (!ref.current?.contains(document.activeElement)) {
      ref.current?.focus({ preventScroll: true });
    }
  }, [index]);

  if (!row) return null;
  return (
    <section
      ref={ref}
      tabIndex={-1}
      className={s.root()}
      aria-label={`Row ${index + 1} of ${count}`}
    >
      <div className={s.head()}>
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
        <h2 className={s.title()}>
          Row {formatNumber(index + 1)}{' '}
          <span className={s.total()}>of {formatNumber(count)}</span>
        </h2>
        <span className={s.spacer()} />
        <Button
          variant="secondary"
          size="xs"
          onClick={() => {
            void navigator.clipboard
              .writeText(JSON.stringify(row, null, 2))
              .then(() => showSuccessNotification('Copied the row as JSON'));
          }}
        >
          Copy as JSON
        </Button>
        <HoverTooltip content="Close (Esc)">
          <Button
            variant="secondary"
            size="xs"
            onClick={onClose}
            className={textButtonStyles()}
          >
            <Icon name={IconName.X} size="xs" />
            Close
          </Button>
        </HoverTooltip>
      </div>
      <div className={s.body()}>
        {hasFilters && (
          <div className={s.filters()}>
            <FieldFilter value={filter} onChange={setFilter} />
          </div>
        )}
        <dl className={s.fields()}>
          {fields.map((column) => {
            const value = row[column];
            const custom = renderValue?.(column, index);
            return (
              <div key={column} className={s.field()}>
                <dt className={s.name()}>{column}</dt>
                <dd className={s.value()}>
                  {custom ?? <FieldValue value={value} />}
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
                  {!custom && !isEmptyValue(value) && (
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

export type RenderRecordValue = (
  column: string,
  index: number,
) => ReactNode | undefined;

export function RecordSidePanel({
  outcome,
  index,
  onIndex,
  onClose,
  renderValue,
}: {
  outcome: RunOutcome;
  index: number;
  onIndex: (index: number) => void;
  onClose: () => void;
  renderValue?: RenderRecordValue;
}) {
  const [isKeyboard, setIsKeyboard] = useState(false);
  useEffect(() => {
    if (!isKeyboard) return;
    const reset = () => setIsKeyboard(false);
    document.addEventListener('pointermove', reset, { once: true });
    return () => document.removeEventListener('pointermove', reset);
  }, [isKeyboard]);
  return (
    <>
      <RowHighlight index={index} isKeyboard={isKeyboard} />
      <RecordPanel
        outcome={outcome}
        index={index}
        isClosing={false}
        placement="panel"
        onIndex={(next, viaKeyboard = false) => {
          setIsKeyboard(viaKeyboard);
          onIndex(next);
        }}
        onClose={onClose}
        renderValue={renderValue}
      />
    </>
  );
}
