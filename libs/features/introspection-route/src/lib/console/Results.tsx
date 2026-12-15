import {
  createContext,
  memo,
  use,
  useMemo,
  useState,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
} from 'react';
import { useListDeployments } from '@restate/data-access-admin-api-hooks';
import { Button } from '@restate/ui-button';
import {
  Dropdown,
  DropdownItem,
  DropdownMenu,
  DropdownPopover,
  DropdownTrigger,
} from '@restate/ui-dropdown';
import { EmptyState } from '@restate/ui-empty-state';
import { Callout } from '@restate/ui-callout';
import {
  Disclosure,
  DisclosurePanel,
  DisclosureTrigger,
} from '@restate/ui-disclosure';
import { Icon, IconName } from '@restate/ui-icons';
import { Skeleton } from '@restate/ui-loading';
import { Cell, PanelTable, type PanelTableColumn } from '@restate/ui-table';
import { DateTooltip, HoverTooltip } from '@restate/ui-tooltip';
import {
  formatCompactTime,
  formatMilliseconds,
  formatNumber,
  formatPlurals,
} from '@restate/util-intl';
import { SnapshotTimeProvider } from '@restate/util-snapshot-time';
import { tv } from '@restate/util-styles';
import type { Key } from 'react-aria-components';
import {
  type CellFormat,
  IntrospectionServicesContext,
  renderIntrospectionCell,
} from '../IntrospectionCell';
import type { SqlFix, SqlProblem } from './errors';
import type { RunOutcome, RunState } from './run';
import { textButtonStyles, type RowLimit } from './RunControls';
import { toCsv } from './sql';

const styles = tv({
  slots: {
    root: 'flex min-w-0 flex-col',
    bar: 'flex min-h-10 flex-wrap items-center gap-x-3 gap-y-1 px-4 text-xs text-muted',
    count: 'font-medium text-secondary tabular-nums',
    meta: 'flex items-center gap-x-1.5 whitespace-nowrap tabular-nums',
    took: 'flex items-center gap-x-1.5 @max-xs/console-bar:hidden',
    ranAt: 'flex items-center gap-x-1.5 @max-lg/console-bar:hidden',
    dot: 'text-subtle',
    actions: 'ml-auto flex items-center gap-1',
    pending: 'h-3 w-28',
    error: 'flex flex-col gap-2 px-3 pb-3',
    problem: 'font-medium',
    fix: 'mt-2 flex',
    serverMessage:
      'mt-1 max-h-40 overflow-auto font-mono text-2xs leading-4 [overflow-wrap:anywhere] whitespace-pre-wrap text-muted',
    plan: 'flex flex-col gap-3 px-3 pb-4',
    planCard: 'overflow-hidden rounded-xl border bg-surface shadow-xs',
    planTitle:
      'border-b px-3 py-2 text-xs font-semibold [overflow-wrap:anywhere] text-secondary',
    planBody:
      'overflow-x-auto p-3 font-mono text-xs leading-5 whitespace-pre text-secondary',
    nullCell: 'min-h-6',
    openCell: 'px-1.5',
    openRow: 'relative flex h-6 items-center justify-center',
    rowNumber:
      'font-mono text-2xs text-subtle tabular-nums group-focus-within/row:invisible group-hover/row:invisible',
    openButton:
      'absolute inset-0 flex items-center justify-center opacity-0 group-focus-within/row:opacity-100 group-hover/row:opacity-100',
    nullValue: 'font-mono text-2xs text-subtle',
    edited: 'min-w-0 truncate text-subtle',
  },
  variants: {
    density: {
      page: {},
      cell: { bar: 'px-3' },
      toolbar: { bar: 'w-full px-4 pb-1' },
      dock: { bar: 'min-h-0 min-w-0 flex-1 flex-nowrap pr-0 pl-1' },
      console: {
        error:
          'relative z-10 mb-[calc(-1*var(--cp-toolbar-tuck,0px))] px-2 pt-[calc(var(--cp-section-pt,0px)+0.5rem)]',
        plan: 'px-2 pt-[calc(var(--cp-section-pt,0px)+0.5rem)]',
      },
    },
  },
});

function useIntrospectionServices() {
  const { data: deployments } = useListDeployments({ refetchOnMount: false });
  const names = Array.from(deployments?.services.keys() ?? [])
    .sort()
    .join('\n');
  return useMemo(() => new Set(names ? names.split('\n') : []), [names]);
}

function download(outcome: RunOutcome, format: 'json' | 'csv') {
  const content =
    format === 'json'
      ? JSON.stringify(
          { query: outcome.request.statement, rows: outcome.rows },
          null,
          2,
        )
      : toCsv(outcome.rows, outcome.columns);
  const blob = new Blob([content], {
    type: format === 'json' ? 'application/json' : 'text/csv',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `introspection-result.${format}`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function DownloadMenu({
  outcome,
  isCompact,
}: {
  outcome: RunOutcome;
  isCompact: boolean;
}) {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <Dropdown isOpen={isOpen} onOpenChange={setIsOpen}>
      <DropdownTrigger>
        {isCompact ? (
          <HoverTooltip content="Download" disabled={isOpen}>
            <Button variant="icon" size="sm" aria-label="Download">
              <Icon name={IconName.Download} size="sm" />
            </Button>
          </HoverTooltip>
        ) : (
          <Button variant="ghost" size="xs">
            Download
            <Icon name={IconName.ChevronsUpDown} size="xs" />
          </Button>
        )}
      </DropdownTrigger>
      <DropdownPopover placement="bottom end">
        <DropdownMenu
          aria-label="Download the result"
          onSelect={(key) => download(outcome, key as 'json' | 'csv')}
        >
          <DropdownItem value="csv">CSV</DropdownItem>
          <DropdownItem value="json">JSON</DropdownItem>
        </DropdownMenu>
      </DropdownPopover>
    </Dropdown>
  );
}

const NEXT_LIMIT: Partial<Record<string, RowLimit>> = {
  '100': 1000,
  '1000': 10000,
};

export function shownOutcome(run: RunState) {
  return run.isRunning || run.error || run.isCancelled
    ? run.lastGood
    : run.outcome;
}

export interface ResultsBarProps {
  run: RunState;
  isEdited?: boolean;
  onLoadMore?: (limit: RowLimit) => void;
  maxLimit?: number;
  idle?: ReactNode;
  actions?: ReactNode;
  density?: 'page' | 'cell' | 'toolbar' | 'dock';
}

export function ResultsBar({
  run,
  isEdited = false,
  onLoadMore,
  maxLimit,
  idle,
  actions,
  density = 'page',
}: ResultsBarProps) {
  const s = styles({ density });
  const shown = shownOutcome(run);
  const isStale = Boolean(shown) && shown !== run.outcome;
  const current = run.outcome;
  const next =
    current?.request.limit != null
      ? NEXT_LIMIT[String(current.request.limit)]
      : undefined;
  const nextLimit =
    next != null && (maxLimit === undefined || next <= maxLimit)
      ? next
      : undefined;

  if (!run.request && !shown) {
    return idle || actions ? (
      <div className={s.bar()}>
        {idle}
        <div className={s.actions()}>{actions}</div>
      </div>
    ) : null;
  }

  return (
    <div className={s.bar()}>
      {run.isRunning ? (
        <>
          <Skeleton className={s.pending()} />
          <span className="sr-only">Running…</span>
        </>
      ) : run.error ? (
        <span className="font-medium text-danger">
          Query failed
          {run.error.queryDurationMs !== undefined &&
            ` after ${formatMilliseconds(run.error.queryDurationMs)}`}
        </span>
      ) : run.isCancelled ? (
        <span>Cancelled. Run it again to get results.</span>
      ) : current ? (
        current.request.mode === 'explain' ? (
          <span className={s.count()}>Query plan</span>
        ) : (
          <>
            <span className={s.meta()}>
              {current.hasMore ? (
                <HoverTooltip
                  content={`The query has more rows. Only the first ${formatNumber(current.rows.length)} are shown: add filters or your own LIMIT to choose which.`}
                >
                  <span>
                    First{' '}
                    <span className={s.count()}>
                      {formatNumber(current.rows.length)}
                    </span>{' '}
                    rows
                  </span>
                </HoverTooltip>
              ) : (
                <span>
                  <span className={s.count()}>
                    {formatNumber(current.rows.length)}
                  </span>{' '}
                  {formatPlurals(current.rows.length, {
                    one: 'row',
                    other: 'rows',
                  })}
                </span>
              )}
              <span className={s.took()}>
                <span aria-hidden className={s.dot()}>
                  ·
                </span>
                <span>
                  {formatMilliseconds(Math.round(current.durationMs))}
                </span>
              </span>
              <span className={s.ranAt()}>
                <span aria-hidden className={s.dot()}>
                  ·
                </span>
                <span>
                  as of{' '}
                  <DateTooltip
                    date={new Date(current.finishedAt)}
                    title="Ran at"
                  >
                    {formatCompactTime(new Date(current.finishedAt))}
                  </DateTooltip>
                </span>
              </span>
            </span>
            {current.hasMore && onLoadMore && nextLimit && (
              <Button
                variant="secondary"
                size="xs"
                onClick={() => onLoadMore(nextLimit)}
              >
                Load up to {formatNumber(nextLimit)}
              </Button>
            )}
            {isEdited && <span className={s.edited()}>Edited since run</span>}
          </>
        )
      ) : null}
      {isStale && !run.error && (
        <span className="text-subtle">Showing the previous result</span>
      )}
      <div className={s.actions()}>
        {current &&
          current.request.mode === 'run' &&
          current.rows.length > 0 && (
            <DownloadMenu outcome={current} isCompact={density === 'dock'} />
          )}
        {actions}
      </div>
    </div>
  );
}

export interface ResultsProps {
  run: RunState;
  problem?: SqlProblem;
  onFix?: (fix: SqlFix) => void;
  onOpenRow?: (index: number) => void;
  openRow?: number | null;
  showBar?: boolean;
  isEdited?: boolean;
  onLoadMore?: (limit: RowLimit) => void;
  density?: 'page' | 'cell' | 'console';
  empty?: ReactNode;
  shown?: RunOutcome | null;
  loadingColumns?: string[];
  cellFormat?: CellFormat;
}

export function Results({
  run,
  shown: shownProp,
  problem,
  onFix,
  onOpenRow,
  openRow = null,
  showBar = true,
  isEdited = false,
  onLoadMore,
  density = 'page',
  empty,
  loadingColumns,
  cellFormat,
}: ResultsProps) {
  const s = styles({ density });
  const shown =
    shownProp === undefined ? shownOutcome(run) : (shownProp ?? undefined);

  if (!run.request && !shown) {
    return <>{empty}</>;
  }

  return (
    <div className={s.root()}>
      {showBar && (
        <ResultsBar
          run={run}
          isEdited={isEdited}
          onLoadMore={onLoadMore}
          density={density === 'console' ? 'page' : density}
        />
      )}
      {run.error && (
        <div className={s.error()}>
          <Callout intent="danger">
            <span className={s.problem()}>
              {problem?.message ?? 'The server couldn’t run this query.'}
            </span>
            {problem?.fix && (
              <span className={s.fix()}>
                <Button
                  variant="secondary"
                  size="xs"
                  onClick={() => problem.fix && onFix?.(problem.fix)}
                  className={textButtonStyles()}
                >
                  {problem.fix.label}
                </Button>
              </span>
            )}
          </Callout>
          {problem ? (
            <Disclosure>
              <DisclosureTrigger>The server’s message</DisclosureTrigger>
              <DisclosurePanel>
                <pre className={s.serverMessage()}>{run.error.message}</pre>
              </DisclosurePanel>
            </Disclosure>
          ) : (
            <pre className={s.serverMessage()}>{run.error.message}</pre>
          )}
        </div>
      )}
      {!shown &&
        run.request &&
        run.request.mode !== 'explain' &&
        !run.error &&
        !run.isCancelled && (
          <LoadingTable columns={loadingColumns} hasOpen={Boolean(onOpenRow)} />
        )}
      {shown &&
        (shown.request.mode === 'explain' ? (
          <PlanView outcome={shown} density={density} />
        ) : (
          <>
            {openRow !== null && <RowHighlight index={openRow} />}
            <ResultTable
              outcome={shown}
              onOpenRow={onOpenRow}
              cellFormat={cellFormat}
            />
          </>
        ))}
    </div>
  );
}

const PLACEHOLDER_COLUMNS = ['1', '2', '3', '4'];

function LoadingTable({
  columns,
  hasOpen,
}: {
  columns?: string[];
  hasOpen: boolean;
}) {
  const tableColumns = useMemo<PanelTableColumn[]>(
    () => [
      ...(hasOpen
        ? [
            {
              id: OPEN_COLUMN,
              name: 'Open row',
              hideLabel: true,
              allowsSorting: false,
              width: 36,
            },
          ]
        : []),
      ...(columns && columns.length > 0
        ? columns.map((name, index) => ({
            id: name,
            name,
            isRowHeader: index === 0,
            allowsSorting: false,
            minWidth: minColumnWidth(name, []),
          }))
        : PLACEHOLDER_COLUMNS.map((id, index) => ({
            id: `placeholder-${id}`,
            name: 'Loading',
            hideLabel: true,
            isRowHeader: index === 0,
            allowsSorting: false,
          }))),
    ],
    [columns, hasOpen],
  );
  return (
    <PanelTable
      aria-label="Query results"
      columns={tableColumns}
      items={[]}
      isLoading
      numOfRows={8}
      renderCell={() => <Cell />}
    />
  );
}

export function RowHighlight({
  index,
  isKeyboard = false,
}: {
  index: number;
  isKeyboard?: boolean;
}) {
  const selected = `[data-console-results] [data-console-row="${index}"]`;
  const others = `[data-console-results] [data-console-row]:not([data-console-row="${index}"]):hover`;
  return (
    <style>{`${selected},${selected}:hover{background-color:var(--background-color-accent-subtle)}${selected} [data-open-row] button{color:var(--text-color-accent)}${selected} [data-open-button]{opacity:1}${selected} [data-row-number]{visibility:hidden}${isKeyboard ? `${others}{background-color:transparent}` : ''}`}</style>
  );
}

function rowAttributes(item: ResultItem) {
  return { 'data-console-row': item.id };
}

const INTERACTIVE =
  'a,button,input,textarea,select,[role="button"],[role="link"],[role="checkbox"],[slot]';

function plainRowTarget(event: MouseEvent | PointerEvent) {
  if (event.button !== 0) return null;
  const target = event.target instanceof Element ? event.target : null;
  if (!target || target.closest(INTERACTIVE)) return null;
  return target.closest<HTMLElement>('[data-console-row]');
}

function skipTablePress(event: PointerEvent) {
  if (event.pointerType === 'touch') return;
  if (plainRowTarget(event)) event.stopPropagation();
}

function keepTableFocus(event: MouseEvent) {
  if (plainRowTarget(event)) event.preventDefault();
}

function PlanView({
  outcome,
  density,
}: {
  outcome: RunOutcome;
  density: ResultsProps['density'];
}) {
  const s = styles({ density });
  return (
    <div className={s.plan()}>
      {outcome.rows.map((row, index) => (
        <section key={index} className={s.planCard()}>
          <h3 className={s.planTitle()}>
            {String(row['plan_type'] ?? 'Plan')}
          </h3>
          <pre className={s.planBody()}>{String(row['plan'] ?? '')}</pre>
        </section>
      ))}
    </div>
  );
}

type CellRow = Parameters<typeof renderIntrospectionCell>[1];

const cellStyles = styles();

type ResultItem = { id: string; row: CellRow };

const canRecycleResult = () => true;

function getResultHeaderText(item: ResultItem, { id }: { id: string }) {
  return String(item.row[id] ?? 'NULL');
}

const OPEN_COLUMN = '__open_row__';

const OpenRowContext = createContext<((index: number) => void) | undefined>(
  undefined,
);

function OpenRowCell({ index }: { index: number }) {
  const open = use(OpenRowContext);
  return (
    <Cell className={cellStyles.openCell()}>
      <span data-open-row="" className={cellStyles.openRow()}>
        <span data-row-number="" className={cellStyles.rowNumber()}>
          {index + 1}
        </span>
        <span data-open-button="" className={cellStyles.openButton()}>
          <Button
            variant="icon"
            size="xs"
            aria-label={`Open row ${index + 1}`}
            onClick={() => open?.(index)}
          >
            <Icon name={IconName.Maximize} size="xs" />
          </Button>
        </span>
      </span>
    </Cell>
  );
}

function resultCellRenderer(format: CellFormat) {
  return function renderResultCell(item: ResultItem, { id }: { id: string }) {
    if (id === OPEN_COLUMN) {
      return <OpenRowCell key={id} index={Number(item.id)} />;
    }
    return item.row[id] === undefined || item.row[id] === null ? (
      <Cell key={id} className={cellStyles.nullCell()}>
        <span className={cellStyles.nullValue()}>NULL</span>
      </Cell>
    ) : (
      renderIntrospectionCell(id, item.row, format)
    );
  };
}

const CELL_RENDERERS = {
  auto: resultCellRenderer('auto'),
  plain: resultCellRenderer('plain'),
} satisfies Record<CellFormat, ReturnType<typeof resultCellRenderer>>;

const ID_VALUE = /^(inv|vq|dp)_/;
const DATE_VALUE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

function minColumnWidth(column: string, rows: RunOutcome['rows']) {
  let longest = 0;
  for (const row of rows.slice(0, 50)) {
    const value = row[column];
    if (typeof value === 'string' && ID_VALUE.test(value)) return 170;
    if (typeof value === 'string' && DATE_VALUE.test(value)) return 120;
    if (typeof value === 'string' || typeof value === 'number') {
      longest = Math.max(longest, String(value).length);
    }
  }
  return Math.min(200, Math.max(100, Math.round(24 + longest * 7.5)));
}

export const ResultTable = memo(function ResultTable({
  outcome,
  onOpenRow,
  cellFormat = 'auto',
}: {
  outcome: RunOutcome;
  onOpenRow?: (index: number) => void;
  cellFormat?: CellFormat;
}) {
  const s = styles();
  const services = useIntrospectionServices();
  const hasOpen = Boolean(onOpenRow);
  const rowCount = outcome.rows.length;
  const columns = useMemo<PanelTableColumn[]>(
    () =>
      outcome.columns.length > 0
        ? [
            ...(hasOpen
              ? [
                  {
                    id: OPEN_COLUMN,
                    name: 'Open row',
                    hideLabel: true,
                    allowsSorting: false,
                    width: Math.max(36, 18 + 7 * String(rowCount).length),
                  },
                ]
              : []),
            ...outcome.columns.map((name, index) => ({
              id: name,
              name,
              isRowHeader: index === 0,
              allowsSorting: false,
              minWidth: minColumnWidth(name, outcome.rows),
            })),
          ]
        : [{ id: '__actions__', name: '', isRowHeader: true }],
    [outcome.columns, outcome.rows, hasOpen, rowCount],
  );
  const onRowAction = useMemo(
    () => (onOpenRow ? (key: Key) => onOpenRow(Number(key)) : undefined),
    [onOpenRow],
  );
  const openClickedRow = useMemo(
    () =>
      onOpenRow
        ? (event: MouseEvent) => {
            const row = plainRowTarget(event);
            if (!row || event.detail === 0) return;
            event.stopPropagation();
            if (window.getSelection()?.isCollapsed === false) return;
            onOpenRow(Number(row.dataset['consoleRow']));
          }
        : undefined,
    [onOpenRow],
  );
  const items = useMemo(
    () =>
      outcome.rows.map((row, index) => ({
        id: String(index),
        row: row as CellRow,
      })),
    [outcome.rows],
  );

  return (
    <SnapshotTimeProvider lastSnapshot={outcome.finishedAt}>
      <IntrospectionServicesContext value={services}>
        <OpenRowContext value={onOpenRow}>
          <div
            data-console-results=""
            onPointerDownCapture={onOpenRow ? skipTablePress : undefined}
            onMouseDownCapture={onOpenRow ? keepTableFocus : undefined}
            onClickCapture={openClickedRow}
          >
            <PanelTable
              aria-label="Query results"
              columns={columns}
              items={items}
              bodyDependencies={[columns]}
              numOfRows={Math.min(items.length || 3, 8)}
              emptyPlaceholder={
                <EmptyState
                  icon={IconName.ScanSearch}
                  title="No rows"
                  description="The query ran and returned no rows."
                />
              }
              rowClassName="bg-transparent [content-visibility:auto]"
              canRecycleRow={canRecycleResult}
              getRowHeaderText={getResultHeaderText}
              rowDataAttributes={rowAttributes}
              rowDependencies={[columns]}
              onRowAction={onRowAction}
              renderCell={CELL_RENDERERS[cellFormat]}
            />
          </div>
        </OpenRowContext>
      </IntrospectionServicesContext>
    </SnapshotTimeProvider>
  );
});
