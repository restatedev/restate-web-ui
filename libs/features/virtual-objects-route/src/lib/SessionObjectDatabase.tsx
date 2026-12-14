import {
  sessionObjectSqlHook,
  useQuerySessionObject,
  useRefreshSessionObjectDatabase,
  type SessionObjectQueryValue,
} from '@restate/data-access-admin-api-hooks';
import {
  QUERY_PARAM,
  SqlConsole,
  toSingleLine,
  trimStatement,
  type SchemaTable,
} from '@restate/features-introspection-route';
import { Button } from '@restate/ui-button';
import { Card, CardHeader, CardHeroValue, CardRow } from '@restate/ui-card';
import { ContentPanelToolbar } from '@restate/ui-content-panel';
import { EmptyState } from '@restate/ui-empty-state';
import { ErrorBanner } from '@restate/ui-error';
import { Icon, IconName } from '@restate/ui-icons';
import { Rail, RailLayout, RailMain, RailNav } from '@restate/ui-rail';
import { Tooltip, TooltipContent, TooltipTrigger } from '@restate/ui-tooltip';
import { RestateError } from '@restate/util-errors';
import { formatBytes, formatNumber } from '@restate/util-intl';
import { tv } from '@restate/util-styles';
import { useMemo } from 'react';
import { useLocation, useSearchParams } from 'react-router';
import { quoteSqlIdentifier } from './sessionObjects';

const MAX_ROWS = 1_000;

const TABLES_SQL =
  "SELECT m.name AS table_name, (SELECT json_group_array(p.name) FROM pragma_table_info(m.name) AS p) AS columns, instr(upper(m.sql), 'WITHOUT ROWID') = 0 AS has_rowid FROM sqlite_schema AS m WHERE m.type = 'table' AND substr(m.name, 1, 7) <> 'sqlite_' ORDER BY m.name";

export interface SessionObjectTable {
  name: string;
  rows?: number;
  columns: string[];
  hasRowid: boolean;
}

const BARE_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const RESERVED_NAMES = new Set(
  'ALL ALTER AND AS BETWEEN BY CASE CHECK COLLATE COLUMN CONSTRAINT CREATE DEFAULT DELETE DISTINCT DROP ELSE EXCEPT EXISTS FROM GROUP HAVING IN INDEX INSERT INTERSECT INTO IS JOIN LIMIT NOT NULL ON OR ORDER PRIMARY REFERENCES SELECT SET TABLE THEN TO UNION UNIQUE UPDATE USING VALUES WHEN WHERE WINDOW WITH'.split(
    ' ',
  ),
);

function sqlName(name: string) {
  return BARE_NAME.test(name) && !RESERVED_NAMES.has(name.toUpperCase())
    ? name
    : quoteSqlIdentifier(name);
}

function tableSql(name: string) {
  return `SELECT * FROM ${sqlName(name)}`;
}

function sameStatement(a: string, b: string) {
  const normalize = (sql: string) =>
    trimStatement(toSingleLine(sql)).toLowerCase();
  return normalize(a) === normalize(b);
}

function tableOfStatement(tables: SessionObjectTable[], statement: string) {
  return tables.find(
    (table) =>
      sameStatement(statement, tableSql(table.name)) ||
      sameStatement(
        statement,
        `SELECT * FROM ${quoteSqlIdentifier(table.name)}`,
      ),
  );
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

const refreshStyles = tv({
  slots: {
    button: 'mt-0.75 shrink-0',
    icon: 'h-3.5 w-3.5',
  },
  variants: {
    isFetching: { true: { icon: 'animate-spin' } },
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
  const s = refreshStyles({ isFetching });
  return (
    <Tooltip>
      <TooltipTrigger>
        <Button
          type="button"
          variant="icon"
          size="sm"
          className={s.button()}
          aria-label={isFetching ? 'Refreshing database' : 'Refresh database'}
          onClick={() => {
            void refresh();
            onRefresh?.();
          }}
          disabled={isFetching}
        >
          <Icon name={IconName.Retry} className={s.icon()} />
        </Button>
      </TooltipTrigger>
      <TooltipContent size="sm">Refresh database</TooltipContent>
    </Tooltip>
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
  const query = searchParams.get(QUERY_PARAM);
  const linkedTable = searchParams.get('table');
  const first = tables.at(0);
  const startTable =
    tables.find((table) => table.name === linkedTable) ?? first;
  const selected =
    query !== null ? tableOfStatement(tables, query)?.name : startTable?.name;
  const useKeyQuery = useMemo(
    () => sessionObjectSqlHook(service, objectKey),
    [objectKey, service],
  );
  const schema = useMemo<SchemaTable[]>(
    () =>
      tables.map((table) => ({
        name: table.name,
        columns: table.columns.map((name) => ({ name, type: 'column' })),
      })),
    [tables],
  );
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
          next.delete('table');
          next.set(QUERY_PARAM, tableSql(table.name));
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
        <ContentPanelToolbar>{refreshButton}</ContentPanelToolbar>
        <div className="px-5 py-16">
          <DatabaseUnavailable error={error} />
        </div>
      </>
    );
  }

  const rail = (
    <Rail aria-label="Tables" resizeLabel="Resize tables">
      <RailNav
        groups={groups}
        selectedId={selected ?? ''}
        isLoading={isPending}
        searchLabel="Find a table"
        emptyLabel={(text) => <>No table matches “{text}”</>}
      />
    </Rail>
  );

  if (isPending) {
    return (
      <RailLayout>
        {rail}
        <RailMain>
          <ContentPanelToolbar>{refreshButton}</ContentPanelToolbar>
        </RailMain>
      </RailLayout>
    );
  }

  return (
    <SqlConsole
      tables={schema}
      useQuery={useKeyQuery}
      initialQuery={startTable ? tableSql(startTable.name) : ''}
      tools={false}
      maxLimit={MAX_ROWS}
      placeholder="SELECT * FROM …"
      idle={
        <span className="text-xs text-muted">
          Queries read this key’s database. Writes are rejected.
        </span>
      }
      empty={
        <div className="px-5 py-16">
          {tables.length ? (
            <EmptyState
              icon={IconName.Database}
              title="Run a query"
              description="Pick a table on the left, or write SQL below."
            />
          ) : (
            <EmptyState
              icon={IconName.Database}
              title="No tables yet"
              description="Tables appear after the object’s schema runs on its first invocation."
            />
          )}
        </div>
      }
      toolbarActions={refreshButton}
      wrapResults={(results) => (
        <RailLayout>
          {rail}
          <RailMain>{results}</RailMain>
        </RailLayout>
      )}
    />
  );
}
