import {
  actorSqlHook,
  useQueryActor,
  useRefreshActorDatabase,
  type ActorQueryValue,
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
import {
  Rail,
  RailLayout,
  RailMain,
  RailNav,
  RailNavPicker,
  useIsRailVisible,
} from '@restate/ui-rail';
import { HoverTooltip } from '@restate/ui-tooltip';
import { RestateError } from '@restate/util-errors';
import { formatBytes, formatNumber } from '@restate/util-intl';
import { tv } from '@restate/util-styles';
import { useCallback, useMemo, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router';
import { quoteSqlIdentifier } from './actors';

const TABLE_PARAM = 'table';
const MAX_ROWS = 1_000;

const TABLES_SQL =
  "SELECT m.name AS table_name, (SELECT json_group_array(p.name) FROM pragma_table_info(m.name) AS p) AS columns, instr(upper(m.sql), 'WITHOUT ROWID') = 0 AS has_rowid FROM sqlite_schema AS m WHERE m.type = 'table' AND substr(m.name, 1, 7) <> 'sqlite_' ORDER BY m.name";

export interface ActorTable {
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

function tableOfStatement(tables: ActorTable[], statement: string) {
  return tables.find(
    (table) =>
      sameStatement(statement, tableSql(table.name)) ||
      sameStatement(
        statement,
        `SELECT * FROM ${quoteSqlIdentifier(table.name)}`,
      ),
  );
}

export function useActorTables(
  service: string,
  key: string,
  { enabled }: { enabled: boolean },
) {
  const tables = useQueryActor(service, key, TABLES_SQL, { enabled });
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
  const counts = useQueryActor(service, key, countsSql);
  const result = useMemo<ActorTable[]>(() => {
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

function columnsOf(value: ActorQueryValue | undefined) {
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
  return (
    error instanceof RestateError &&
    error.status === 404 &&
    error.restateCode === undefined
  );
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

export function ActorDatabaseCard({
  size,
  tables,
  isLoaded,
  error,
}: {
  size?: number;
  tables: ActorTable[];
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
            SQLite pages kept for this key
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

function RefreshDatabase({
  service,
  objectKey,
  onRefresh,
}: {
  service: string;
  objectKey: string;
  onRefresh?: VoidFunction;
}) {
  const { refresh } = useRefreshActorDatabase(service, objectKey);
  const [isRefreshing, setIsRefreshing] = useState(false);
  return (
    <HoverTooltip content="Refresh">
      <Button
        type="button"
        variant="icon"
        size="sm"
        aria-label={isRefreshing ? 'Refreshing database' : 'Refresh database'}
        onClick={() => {
          setIsRefreshing(true);
          void refresh().finally(() => setIsRefreshing(false));
          onRefresh?.();
        }}
        disabled={isRefreshing}
      >
        <Icon name={IconName.Retry} size="sm" />
      </Button>
    </HoverTooltip>
  );
}

export function ActorDatabase({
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
  tables: ActorTable[];
  isPending: boolean;
  isTruncated?: boolean;
  error: Error | null;
  onRefresh?: VoidFunction;
}) {
  const [searchParams] = useSearchParams();
  const { pathname } = useLocation();
  const linkedTable = searchParams.get(TABLE_PARAM);
  const startTable =
    tables.find((table) => table.name === linkedTable) ?? tables.at(0);
  const [ran, setRan] = useState<{ table?: string; query: string }>();
  const [picks, setPicks] = useState(0);
  const isRailVisible = useIsRailVisible();
  const onSelectTable = useCallback(
    (id: string) => {
      if (id === startTable?.name) {
        setRan(undefined);
        setPicks((count) => count + 1);
      }
    },
    [startTable?.name],
  );
  const selected =
    ran && ran.table === startTable?.name
      ? tableOfStatement(tables, ran.query)?.name
      : startTable?.name;
  const onRun = useCallback(
    (query: string) => setRan({ table: startTable?.name, query }),
    [startTable?.name],
  );
  const useKeyQuery = useMemo(
    () => actorSqlHook(service, objectKey),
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
          next.delete(QUERY_PARAM);
          next.set(TABLE_PARAM, table.name);
          return {
            id: table.name,
            replace: true,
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
    <Rail aria-label="Tables" resizeLabel="Resize tables" side="end">
      <RailNav
        groups={groups}
        selectedId={selected ?? ''}
        onSelect={onSelectTable}
        isLoading={isPending}
        searchLabel="Find a table"
        emptyLabel={(text) => <>No table matches “{text}”</>}
      />
    </Rail>
  );

  return (
    <RailLayout>
      <RailMain>
        {!isPending && (
          <SqlConsole
            key={`${startTable?.name}:${picks}`}
            syncUrl={false}
            onRun={onRun}
            tables={schema}
            useQuery={useKeyQuery}
            initialQuery={startTable ? tableSql(startTable.name) : ''}
            variant="embedded"
            maxLimit={MAX_ROWS}
            cellFormat="plain"
            placeholder="SELECT * FROM …"
            idle={
              <span className="truncate">
                Queries read this key’s database. Writes are rejected.
              </span>
            }
            empty={
              <div className="px-5 py-16">
                {tables.length ? (
                  <EmptyState
                    icon={IconName.Database}
                    title="Run a query"
                    description="Pick a table on the right, or write SQL below."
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
            actions={
              <>
                {!isRailVisible && tables.length > 0 && (
                  <RailNavPicker
                    groups={groups}
                    selectedId={selected}
                    aria-label="Table"
                    onSelect={onSelectTable}
                  />
                )}
                {refreshButton}
              </>
            }
          />
        )}
      </RailMain>
      {rail}
    </RailLayout>
  );
}
