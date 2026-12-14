import {
  useQuerySessionObject,
  useQuerySessionObjectPages,
  useRefreshSessionObjectDatabase,
  type SessionObjectQueryValue,
} from '@restate/data-access-admin-api-hooks';
import { Card, CardHeader, CardHeroValue, CardRow } from '@restate/ui-card';
import { EmptyState } from '@restate/ui-empty-state';
import { ErrorBanner } from '@restate/ui-error';
import { Icon, IconName } from '@restate/ui-icons';
import { Spinner } from '@restate/ui-loading';
import { ContentPanelToolbar } from '@restate/ui-content-panel';
import { Tooltip, TooltipContent, TooltipTrigger } from '@restate/ui-tooltip';
import { Rail, RailLayout, RailMain, RailNav } from '@restate/ui-rail';
import {
  FieldValue,
  ROW_QUERY_PARAM,
  RowsTable,
} from '@restate/features-introspection-route';
import { Button } from '@restate/ui-button';
import { Copy } from '@restate/ui-copy';
import { PANEL_QUERY_PARAM } from '@restate/util-panel';
import { Cell, PanelTable } from '@restate/ui-table';
import { RestateError } from '@restate/util-errors';
import { formatBytes, formatNumber } from '@restate/util-intl';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { showSuccessNotification } from '@restate/ui-notification';
import { tv } from '@restate/util-styles';
import { useLocation, useSearchParams } from 'react-router';
import { formatSqlValue, quoteSqlIdentifier } from './sessionObjects';

const TABLE_QUERY_PARAM = 'table';
const PAGE_ROWS = 200;
const MAX_ROWS = 10_000;
const CELL_LIMIT = 2_000;
const SHOW_ALL_LIMIT = 2_000_000;
const TABLES_SQL =
  "SELECT m.name AS table_name, (SELECT json_group_array(p.name) FROM pragma_table_info(m.name) AS p) AS columns, instr(upper(m.sql), 'WITHOUT ROWID') = 0 AS has_rowid FROM sqlite_schema AS m WHERE m.type = 'table' AND substr(m.name, 1, 7) <> 'sqlite_' ORDER BY m.name";

export interface SessionObjectTable {
  name: string;
  rows?: number;
  columns: string[];
  hasRowid: boolean;
}

export function useSessionObjectTables(
  service: string,
  key: string,
  { enabled }: { enabled: boolean },
) {
  const tables = useQuerySessionObject(service, key, TABLES_SQL, { enabled });
  const schema = useMemo(
    () =>
      new Map(
        (tables.data?.rows ?? []).map((row) => [
          String(row[0]),
          { columns: columnsOf(row[1]), hasRowid: Boolean(Number(row[2])) },
        ]),
      ),
    [tables.data?.rows],
  );
  const names = useMemo(() => Array.from(schema.keys()), [schema]);
  const countsSql = names
    .map(
      (name) =>
        `SELECT '${name.replaceAll("'", "''")}' AS name, count(*) AS n FROM ${quoteSqlIdentifier(name)}`,
    )
    .join(' UNION ALL ');
  const counts = useQuerySessionObject(service, key, countsSql);
  const result = useMemo<SessionObjectTable[]>(() => {
    const byName = new Map(
      counts.data?.rows.map((row) => [String(row[0]), Number(row[1])]) ?? [],
    );
    return names.map((name) => ({
      name,
      rows: byName.get(name),
      columns: schema.get(name)?.columns ?? [],
      hasRowid: schema.get(name)?.hasRowid ?? false,
    }));
  }, [counts.data?.rows, names, schema]);

  return {
    tables: result,
    isLoaded: tables.status !== 'pending',
    isPending: tables.status === 'pending',
    isTruncated: Boolean(tables.data?.truncated),
    error: tables.error,
    dataUpdatedAt: tables.dataUpdatedAt,
  };
}

function columnsOf(value: SessionObjectQueryValue | undefined) {
  if (typeof value !== 'string') {
    return [];
  }
  try {
    const columns: unknown = JSON.parse(value);
    return Array.isArray(columns) ? columns.map(String) : [];
  } catch {
    return [];
  }
}

function rowidOf(value: SessionObjectQueryValue | undefined) {
  if (typeof value === 'number') {
    return String(value);
  }
  return value && typeof value === 'object' && '$bigint' in value
    ? value.$bigint
    : undefined;
}

function isMissingRoute(error: unknown) {
  return error instanceof RestateError && error.status === 404;
}

function DatabaseUnavailable({ error }: { error: Error }) {
  if (isMissingRoute(error)) {
    return (
      <EmptyState
        icon={IconName.Database}
        title="This server can’t read a key’s database yet"
        description="The database lives in the object’s state as pages only the SDK understands. Reading it needs a query route that this Restate version doesn’t have."
      />
    );
  }
  return (
    <EmptyState
      icon={IconName.TriangleAlert}
      intent="danger"
      title="Couldn’t read this key’s database"
    >
      <ErrorBanner error={error} className="w-full" />
    </EmptyState>
  );
}

export function SessionObjectDatabaseCard({
  size,
  tables,
  isLoaded,
  error,
}: {
  size?: number;
  tables: SessionObjectTable[];
  isLoaded: boolean;
  error: Error | null;
}) {
  const rows = tables.reduce((sum, table) => sum + (table.rows ?? 0), 0);
  return (
    <Card intent="none">
      <CardHeader title="Database" icon={IconName.Database} />
      <CardRow variant="hero">
        <div className="min-w-0 flex-auto">
          <div className="text-0.5xs font-medium text-muted">Size</div>
          <div className="mt-0.5 text-2xs text-subtle">
            SQLite pages kept in this key’s state
          </div>
        </div>
        <CardHeroValue>
          {size !== undefined
            ? formatBytes(size, 'B', { isRounded: true })
            : '—'}
        </CardHeroValue>
      </CardRow>
      <CardRow label="Tables">
        <span className="text-xs text-tertiary tabular-nums">
          {!isLoaded || error ? '—' : formatNumber(tables.length)}
        </span>
      </CardRow>
      {!error && (
        <CardRow label="Rows">
          <span className="text-xs text-tertiary tabular-nums">
            {isLoaded ? formatNumber(rows) : '—'}
          </span>
        </CardRow>
      )}
    </Card>
  );
}

interface RowMeta {
  rowid?: string;
  lengths: (number | undefined)[];
}

function toCell(
  value: SessionObjectQueryValue | undefined,
  length: number | undefined,
) {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value === 'object') {
    return '$blob' in value
      ? `blob, ${formatBytes(length ?? 0, 'B', { isRounded: true })}`
      : (formatSqlValue(value) ?? null);
  }
  if (
    typeof value === 'string' &&
    length !== undefined &&
    length > CELL_LIMIT
  ) {
    return `${value}…`;
  }
  return value;
}

function tableRowsSql(table: SessionObjectTable, page: number) {
  const values = table.columns.flatMap((column, index) => {
    const name = quoteSqlIdentifier(column);
    return [
      `CASE WHEN typeof(${name}) = 'blob' THEN substr(${name}, 1, 0) WHEN typeof(${name}) = 'text' AND length(${name}) > ${CELL_LIMIT} THEN substr(${name}, 1, ${CELL_LIMIT}) ELSE ${name} END AS v${index}`,
      `CASE WHEN typeof(${name}) IN ('text', 'blob') THEN length(${name}) END AS l${index}`,
    ];
  });
  return `SELECT ${[...(table.hasRowid ? ['rowid AS r'] : []), ...values].join(', ')} FROM ${quoteSqlIdentifier(table.name)}${table.hasRowid ? ' ORDER BY rowid' : ''} LIMIT ${PAGE_ROWS} OFFSET ${page * PAGE_ROWS}`;
}

const longValueStyles = tv({
  slots: {
    root: 'flex min-w-0 flex-col gap-1',
    meta: 'flex flex-wrap items-center gap-x-2 gap-y-1 text-2xs text-muted',
  },
});

function LongValue({
  service,
  objectKey,
  table,
  column,
  rowid,
  preview,
  length,
}: {
  service: string;
  objectKey: string;
  table: string;
  column: string;
  rowid?: string;
  preview: string;
  length: number;
}) {
  const s = longValueStyles();
  const [request, setRequest] = useState<'show' | 'copy'>();
  const canShowAll = length <= SHOW_ALL_LIMIT;
  const full = useQuerySessionObject(
    service,
    objectKey,
    request && rowid !== undefined
      ? `SELECT ${quoteSqlIdentifier(column)} FROM ${quoteSqlIdentifier(table)} WHERE rowid = ${rowid}`
      : '',
  );
  const value = full.data?.rows[0]?.[0];
  useEffect(() => {
    if (request !== 'copy' || typeof value !== 'string') {
      return;
    }
    setRequest(undefined);
    void navigator.clipboard
      .writeText(value)
      .then(() =>
        showSuccessNotification(`Copied ${formatNumber(length)} characters`),
      );
  }, [length, request, value]);
  if (canShowAll && typeof value === 'string') {
    return (
      <div className={s.root()}>
        <FieldValue value={value} />
        <div className={s.meta()}>
          <span>{formatNumber(length)} characters</span>
          <Copy copyText={value} size="xs" />
        </div>
      </div>
    );
  }
  const isLoading = Boolean(request) && full.isFetching;
  return (
    <div className={s.root()}>
      <FieldValue value={`${preview}…`} />
      <div className={s.meta()}>
        <span>
          The first {formatNumber(CELL_LIMIT)} of {formatNumber(length)}{' '}
          characters
        </span>
        {rowid !== undefined && (
          <Button
            variant="secondary"
            size="xs"
            onClick={() => setRequest(canShowAll ? 'show' : 'copy')}
            disabled={isLoading}
          >
            {isLoading ? 'Loading…' : canShowAll ? 'Show all' : 'Copy all'}
          </Button>
        )}
      </div>
      {full.error && <ErrorBanner error={full.error} className="w-full" />}
    </div>
  );
}

const moreRowsStyles = tv({
  base: 'flex h-9 items-center gap-2.5 border-b bg-muted px-4.5 text-xs font-medium whitespace-nowrap text-secondary',
});

function MoreRows({
  shown,
  total,
  loading,
  error,
  canLoad,
  onLoadMore,
  onRetry,
}: {
  shown: number;
  total: number;
  loading: boolean;
  error: Error | null;
  canLoad: boolean;
  onLoadMore: VoidFunction;
  onRetry: VoidFunction;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const onLoadMoreRef = useRef(onLoadMore);
  useEffect(() => {
    onLoadMoreRef.current = onLoadMore;
  });
  useEffect(() => {
    const element = ref.current;
    if (!element || !canLoad) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        onLoadMoreRef.current();
      }
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [canLoad]);
  if (total <= shown) return null;
  const range = `${formatNumber(shown + 1)}–${formatNumber(Math.min(shown + PAGE_ROWS, total))}`;

  return (
    <div ref={ref} className={moreRowsStyles()}>
      {error ? (
        <>
          <span className="flex min-w-0 items-center gap-2.5 text-danger">
            <Icon name={IconName.TriangleAlert} size="sm" />
            <span className="truncate">
              Couldn’t load rows {range}: {error.message}
            </span>
          </span>
          <Button variant="secondary" size="xs" onClick={onRetry}>
            Try again
          </Button>
        </>
      ) : loading ? (
        <>
          <Spinner size="sm" />
          <span>Loading rows {range}…</span>
        </>
      ) : shown >= MAX_ROWS ? (
        <>
          <Icon name={IconName.Info} size="sm" tone="muted" />
          <span>First {formatNumber(shown)} shown</span>
          <span className="font-normal text-tertiary">
            of {formatNumber(total)} rows
          </span>
        </>
      ) : (
        <>
          <Icon name={IconName.ArrowDown} size="sm" tone="muted" />
          <span>Rows {range}</span>
          <span className="font-normal text-tertiary">
            load when you scroll here
          </span>
        </>
      )}
    </div>
  );
}

function TableRows({
  service,
  objectKey,
  table,
}: {
  service: string;
  objectKey: string;
  table: SessionObjectTable;
}) {
  const [pageCount, setPageCount] = useState(1);
  const sqls = useMemo(
    () =>
      table.columns.length
        ? Array.from({ length: pageCount }, (_, page) =>
            tableRowsSql(table, page),
          )
        : [],
    [pageCount, table],
  );
  const pages = useQuerySessionObjectPages(service, objectKey, sqls);
  const { columns } = table;
  const offset = table.hasRowid ? 1 : 0;
  const { values, rows, metas, isLastFull } = useMemo(() => {
    const firstMissing = pages.findIndex((page) => !page.data);
    const loaded = firstMissing === -1 ? pages : pages.slice(0, firstMissing);
    const values = loaded.flatMap((page) => page.data?.rows ?? []);
    const metas: RowMeta[] = [];
    const rows = values.map((row) => {
      const lengths = columns.map((_, index) => {
        const length = row[offset + index * 2 + 1];
        return typeof length === 'number' ? length : undefined;
      });
      metas.push({
        rowid: table.hasRowid ? rowidOf(row[0]) : undefined,
        lengths,
      });
      return Object.fromEntries(
        columns.map((name, index) => [
          name,
          toCell(row[offset + index * 2], lengths[index]),
        ]),
      );
    });
    return {
      values,
      rows,
      metas,
      isLastFull: loaded.at(-1)?.data?.rows.length === PAGE_ROWS,
    };
  }, [columns, offset, pages, table.hasRowid]);
  const firstPage = pages[0];
  const lastPage = pages.at(-1);
  const isPending = firstPage?.isPending ?? true;
  const isLoadingMore = pages.length > 1 && Boolean(lastPage?.isFetching);
  const loadMoreError = pages.length > 1 ? (lastPage?.error ?? null) : null;
  const dataUpdatedAt = Math.max(0, ...pages.map((page) => page.dataUpdatedAt));
  const renderValue = useCallback(
    (column: string, index: number) => {
      const columnIndex = columns.indexOf(column);
      const length = metas[index]?.lengths[columnIndex];
      const value = values[index]?.[offset + columnIndex * 2];
      if (
        typeof value !== 'string' ||
        length === undefined ||
        length <= CELL_LIMIT
      ) {
        return undefined;
      }
      return (
        <LongValue
          key={`${index}:${column}`}
          service={service}
          objectKey={objectKey}
          table={table.name}
          column={column}
          rowid={metas[index]?.rowid}
          preview={value}
          length={length}
        />
      );
    },
    [columns, metas, objectKey, offset, service, table.name, values],
  );
  const shown = rows.length;
  const total = table.rows ?? shown;

  if (firstPage?.error) {
    return (
      <div className="px-5 py-16">
        <DatabaseUnavailable error={firstPage.error} />
      </div>
    );
  }
  if (isPending) {
    return (
      <PanelTable
        aria-label={`Rows of ${table.name}`}
        columns={[
          { id: '__open', name: 'Open row', hideLabel: true, width: 36 },
          ...columns.map((name, index) => ({
            id: name,
            name,
            isRowHeader: index === 0,
            minWidth: 100,
          })),
        ]}
        items={[]}
        isLoading
        numOfRows={6}
        renderCell={() => <Cell />}
      />
    );
  }
  if (!shown) {
    return (
      <div className="px-5 py-16">
        <EmptyState icon={IconName.Database} title={`${table.name} is empty`} />
      </div>
    );
  }
  return (
    <>
      <RowsTable
        columns={columns}
        rows={rows}
        updatedAt={dataUpdatedAt}
        renderValue={renderValue}
      />
      <MoreRows
        shown={shown}
        total={total}
        loading={isLoadingMore}
        error={loadMoreError}
        canLoad={
          isLastFull &&
          total > shown &&
          shown < MAX_ROWS &&
          !isLoadingMore &&
          !loadMoreError
        }
        onLoadMore={() => setPageCount(Math.ceil(shown / PAGE_ROWS) + 1)}
        onRetry={() => void lastPage?.refetch()}
      />
    </>
  );
}

const refreshStyles = tv({
  base: 'h-3.5 w-3.5',
  variants: {
    isFetching: { true: 'animate-spin' },
  },
});

function RefreshDatabase({
  service,
  objectKey,
  onRefresh,
}: {
  service: string;
  objectKey: string;
  onRefresh?: VoidFunction;
}) {
  const { refresh, isFetching } = useRefreshSessionObjectDatabase(
    service,
    objectKey,
  );
  return (
    <ContentPanelToolbar>
      <Tooltip>
        <TooltipTrigger>
          <Button
            type="button"
            variant="icon"
            size="sm"
            aria-label={isFetching ? 'Refreshing database' : 'Refresh database'}
            onClick={() => {
              void refresh();
              onRefresh?.();
            }}
            disabled={isFetching}
          >
            <Icon
              name={IconName.Retry}
              className={refreshStyles({ isFetching })}
            />
          </Button>
        </TooltipTrigger>
        <TooltipContent size="sm">Refresh database</TooltipContent>
      </Tooltip>
    </ContentPanelToolbar>
  );
}

export function SessionObjectDatabase({
  service,
  objectKey,
  tables,
  isPending,
  isTruncated,
  error,
  onRefresh,
}: {
  service: string;
  objectKey: string;
  tables: SessionObjectTable[];
  isPending: boolean;
  isTruncated?: boolean;
  error: Error | null;
  onRefresh?: VoidFunction;
}) {
  const [searchParams] = useSearchParams();
  const { pathname } = useLocation();
  const requested = searchParams.get(TABLE_QUERY_PARAM);
  const selected =
    tables.find((table) => table.name === requested) ?? tables.at(0);
  const groups = useMemo(
    () => [
      {
        id: 'tables',
        title: 'Tables',
        summary: isTruncated ? (
          <span className="text-2xs text-muted">
            first {formatNumber(tables.length)}
          </span>
        ) : undefined,
        items: tables.map((table) => {
          const next = new URLSearchParams(searchParams);
          next.set(TABLE_QUERY_PARAM, table.name);
          next.delete(PANEL_QUERY_PARAM);
          next.delete(ROW_QUERY_PARAM);
          return {
            id: table.name,
            label:
              table.rows !== undefined
                ? `${table.name} · ${formatNumber(table.rows)}`
                : table.name,
            href: `${pathname}?${next}`,
          };
        }),
      },
    ],
    [isTruncated, pathname, searchParams, tables],
  );

  const refreshButton = (
    <RefreshDatabase
      service={service}
      objectKey={objectKey}
      onRefresh={onRefresh}
    />
  );

  if (error) {
    return (
      <>
        {refreshButton}
        <div className="px-5 py-16">
          <DatabaseUnavailable error={error} />
        </div>
      </>
    );
  }

  return (
    <RailLayout>
      {refreshButton}
      <Rail aria-label="Tables" resizeLabel="Resize tables">
        <RailNav
          groups={groups}
          selectedId={selected?.name ?? ''}
          isLoading={isPending}
          searchLabel="Find a table"
          emptyLabel={(query) => <>No table matches “{query}”</>}
        />
      </Rail>
      <RailMain>
        {selected ? (
          <TableRows
            key={selected.name}
            service={service}
            objectKey={objectKey}
            table={selected}
          />
        ) : (
          !isPending && (
            <div className="px-5 py-16">
              <EmptyState
                icon={IconName.Database}
                title="No tables yet"
                description="Tables appear after the object’s schema runs on its first invocation."
              />
            </div>
          )
        )}
      </RailMain>
    </RailLayout>
  );
}
