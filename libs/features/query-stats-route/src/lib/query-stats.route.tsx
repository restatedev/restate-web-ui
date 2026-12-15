import { client, useAdminBaseUrl } from '@restate/data-access-admin-api';
import {
  clearQueryStats,
  getQueryStatsSnapshot,
  QUERY_ENGINE_HEADER,
  subscribeToQueryStats,
  type QueryPageStat,
  type QueryStat,
} from '@restate/data-access-query';
import { Badge } from '@restate/ui-badge';
import { Button } from '@restate/ui-button';
import {
  ContentPanel,
  ContentPanelBody,
  ContentPanelSection,
  ContentPanelToolbar,
} from '@restate/ui-content-panel';
import { DropdownItem } from '@restate/ui-dropdown';
import { EmptyState } from '@restate/ui-empty-state';
import { ErrorBanner } from '@restate/ui-error';
import {
  AddFilterTrigger,
  FilterBuilder,
  FilterChip,
  type QueryClause,
  type QueryClauseSchema,
  type QueryClauseType,
  useFilterBuilder,
} from '@restate/ui-filter-builder';
import { Icon, IconName } from '@restate/ui-icons';
import { Link } from '@restate/ui-link';
import { SplitButton } from '@restate/ui-split-button';
import { Cell, PanelTable, type PanelTableColumn } from '@restate/ui-table';
import {
  HoverTooltip,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  TruncateWithTooltip,
} from '@restate/ui-tooltip';
import {
  formatDurations,
  formatNumber,
  normaliseDuration,
} from '@restate/util-intl';
import { useMutation } from '@tanstack/react-query';
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from 'react';
import { type SortDescriptor } from 'react-aria-components';
import { useHref } from 'react-router';
import { formatPageLabel } from './pageLabels';
import { formatSql, SqlText } from './sqlDisplay';

type StatsColumn =
  | 'query'
  | 'pages'
  | 'engine'
  | 'count'
  | 'p50'
  | 'p90'
  | 'max'
  | 'timeouts'
  | 'lastExecuted'
  | 'actions';

const STATS_COLUMNS: PanelTableColumn<StatsColumn>[] = [
  {
    id: 'query',
    name: 'Query',
    isRowHeader: true,
    allowsSorting: true,
    defaultWidth: '5fr',
    minWidth: 280,
  },
  { id: 'pages', name: 'Pages', defaultWidth: '2fr', minWidth: 160 },
  { id: 'engine', name: 'Engine', width: 80 },
  {
    id: 'count',
    name: 'Count',
    numeric: true,
    allowsSorting: true,
    preferredSortDirection: 'descending',
    width: 80,
  },
  {
    id: 'p50',
    name: 'p50',
    numeric: true,
    allowsSorting: true,
    preferredSortDirection: 'descending',
    width: 80,
  },
  {
    id: 'p90',
    name: 'p90',
    numeric: true,
    allowsSorting: true,
    preferredSortDirection: 'descending',
    width: 80,
  },
  {
    id: 'max',
    name: 'Max',
    numeric: true,
    allowsSorting: true,
    preferredSortDirection: 'descending',
    width: 100,
  },
  {
    id: 'timeouts',
    name: 'Timeouts',
    numeric: true,
    allowsSorting: true,
    preferredSortDirection: 'descending',
    width: 90,
  },
  {
    id: 'lastExecuted',
    name: 'Last run',
    allowsSorting: true,
    preferredSortDirection: 'descending',
    width: 100,
  },
  { id: 'actions', name: 'Actions', hideLabel: true, width: 40 },
];

function compareStats(a: QueryStat, b: QueryStat, column: StatsColumn): number {
  switch (column) {
    case 'count':
      return a.count - b.count;
    case 'p50':
      return (a.p50 ?? -1) - (b.p50 ?? -1);
    case 'p90':
      return (a.p90 ?? -1) - (b.p90 ?? -1);
    case 'max':
      return (a.max?.durationMs ?? -1) - (b.max?.durationMs ?? -1);
    case 'timeouts':
      return a.timeouts - b.timeouts;
    case 'lastExecuted':
      return a.lastExecutedAt - b.lastExecutedAt;
    default:
      return a.description.localeCompare(b.description);
  }
}

const HOVER_INDICATOR_CLASS =
  'inline cursor-help underline decoration-subtle decoration-dashed decoration-from-font underline-offset-4 hover:decoration-muted';

// A one-line skeleton of the full shape: the tables plus the clauses that
// drive performance. Cheap point lookups (id = ?, id IN (…)) are spelled out
// so they are recognizable at a glance; the full shape is shown on hover.
function compactShape(stat: QueryStat): string {
  const clauses: string[] = [];
  const pointLookup = stat.shape.match(
    /WHERE\s+(?:\w+\.)?(\w+)\s+(?:(=)\s*\?|(IN)\s*\((?:…|≤\d[^)]*)\))/,
  );
  if (pointLookup) {
    const [, column, equals] = pointLookup;
    const predicate = equals ? `${column} = ?` : `${column} IN (…)`;
    const hasMoreConditions = stat.shape.includes(' AND ');
    clauses.push(`WHERE ${predicate}${hasMoreConditions ? ' …' : ''}`);
  } else if (stat.shape.includes('WHERE')) {
    clauses.push('WHERE …');
  }
  if (stat.shape.includes('GROUP BY')) {
    clauses.push('GROUP BY …');
  }
  if (stat.shape.includes('ORDER BY')) {
    clauses.push('ORDER BY …');
  }
  // The sampled-mode variant carries its own inner LIMIT; ignore it so the
  // compact line reports the statement's outer bound.
  const withoutSampledVariant = stat.shape.replaceAll(
    /\[sampled:[^\]]*\]/g,
    '',
  );
  const limits = [...withoutSampledVariant.matchAll(/LIMIT\s+(≤?\s?[\d,]+)/g)];
  const limit = limits.at(-1)?.[1];
  if (limit) {
    clauses.push(`LIMIT ${limit}`);
  }
  return `SELECT … FROM ${stat.tables.join(', ')}${
    clauses.length > 0 ? ` ${clauses.join(' ')}` : ''
  }`;
}

function matchesFilters(
  stat: QueryStat,
  filters: QueryClause<QueryClauseType>[],
): boolean {
  return filters.every((filter) => {
    if (!filter.isValid || !Array.isArray(filter.value.value)) return true;
    const values = filter.value.value;
    if (filter.id === 'tables') {
      return values.some((value) => stat.tables.includes(value));
    }
    if (filter.id === 'pages') {
      return values.some((value) =>
        stat.pages.some(({ page }) => page === value),
      );
    }
    return true;
  });
}

function formatMs(value: number | null | undefined): string {
  if (value === null || value === undefined) return '–';
  return formatDurations(
    normaliseDuration({ milliseconds: Math.round(value) }),
  );
}

function formatEngine(engine: string): string {
  return engine.toUpperCase();
}

function formatAgo(now: number, timestamp: number): string {
  const elapsed = now - timestamp;
  if (elapsed < 1000) return 'just now';
  const duration = formatDurations(
    normaliseDuration({ seconds: Math.floor(elapsed / 1000) }),
  );
  return `${duration} ago`;
}

function queryTooltipCopyText(stat: QueryStat): string {
  return [
    `Query pattern\n${stat.shape}`,
    ...(stat.max?.sql
      ? [
          `Slowest recorded query (${formatMs(stat.max.durationMs)}${
            stat.max.engine ? `, ${formatEngine(stat.max.engine)}` : ''
          }${stat.max.timedOut ? ', timed out' : ''})\n${stat.max.sql}`,
        ]
      : []),
  ].join('\n\n');
}

function QueryTooltipContent({ stat }: { stat: QueryStat }) {
  return (
    <div className="flex max-w-[64rem] flex-col gap-3 whitespace-normal">
      <div>
        <div className="mb-1 font-sans text-2xs! font-medium text-inverse-muted!">
          Query pattern
        </div>
        <div className="font-mono whitespace-pre">
          <SqlText
            sql={formatSql(stat.shape)}
            tables={stat.tables}
            surface="dark"
          />
        </div>
      </div>
      {stat.max?.sql && (
        <div className="border-t border-neutral-strong/80 pt-3">
          <div className="mb-1 flex items-center gap-2 font-sans">
            <span className="text-2xs! font-medium text-inverse-muted!">
              Slowest recorded query
            </span>
            <span className="text-2xs! text-inverse-subtle! tabular-nums">
              {formatMs(stat.max.durationMs)}
              {stat.max.engine ? ` · ${formatEngine(stat.max.engine)}` : ''}
              {stat.max.timedOut ? ' · Timed out' : ''}
            </span>
          </div>
          <div className="font-mono whitespace-pre">
            <SqlText
              sql={formatSql(stat.max.sql)}
              tables={stat.tables}
              surface="dark"
            />
          </div>
        </div>
      )}
    </div>
  );
}

function downloadTextFile(filename: string, content: string, type: string) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

function fileTimestamp() {
  return new Date().toISOString().replaceAll(':', '-');
}

function explainAnalyzeCommand(verbose: boolean) {
  return verbose ? 'EXPLAIN ANALYZE VERBOSE' : 'EXPLAIN ANALYZE';
}

function explainFileContent(
  stat: QueryStat,
  rows: Record<string, unknown>[],
  verbose: boolean,
): string {
  const { max } = stat;
  const command = explainAnalyzeCommand(verbose);
  return [
    `-- ${command}: ${stat.id}`,
    `-- ${stat.description}`,
    ...(max
      ? [
          `-- Slowest recorded execution: ${Math.round(max.durationMs)}ms${
            max.timedOut ? ' (timed out)' : ''
          } on ${max.page ?? 'unknown page'} at ${new Date(
            max.executedAt,
          ).toISOString()}`,
          ...(max.engine
            ? [`-- Query engine: ${formatEngine(max.engine)}`]
            : []),
        ]
      : []),
    '',
    '-- SQL',
    max?.sql ? formatSql(max.sql) : '',
    '',
    '-- Plan',
    ...rows.map((row) => {
      const planType = row['plan_type'];
      const plan = row['plan'];
      return [
        planType !== undefined ? `-- ${String(planType)}` : undefined,
        plan !== undefined ? String(plan) : JSON.stringify(row),
      ]
        .filter(Boolean)
        .join('\n');
    }),
  ].join('\n');
}

function useExplainAnalyze() {
  const baseUrl = useAdminBaseUrl();
  return useMutation({
    mutationFn: async ({
      stat,
      verbose,
    }: {
      stat: QueryStat;
      verbose: boolean;
    }) => {
      if (!stat.max?.sql) {
        throw new Error('No recorded execution to explain.');
      }
      const command = explainAnalyzeCommand(verbose);
      const { data } = await client.POST('/query', {
        baseUrl,
        params: { query: { name: 'query-stats-explain' } },
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          ...(stat.max.engine
            ? { [QUERY_ENGINE_HEADER]: stat.max.engine }
            : {}),
        },
        body: { query: `${command} ${stat.max.sql}` },
      });
      return (data ?? { rows: [] }) as { rows?: Record<string, unknown>[] };
    },
    onSuccess: (data, { stat, verbose }) => {
      downloadTextFile(
        `explain-analyze${verbose ? '-verbose' : ''}-${stat.id.replaceAll('/', '-')}-${fileTimestamp()}.txt`,
        explainFileContent(stat, data.rows ?? [], verbose),
        'text/plain',
      );
    },
  });
}

function QueryActions({
  stat,
  explain,
}: {
  stat: QueryStat;
  explain: ReturnType<typeof useExplainAnalyze>;
}) {
  const isRunning = explain.isPending && explain.variables?.stat.id === stat.id;
  const isDisabled = !stat.max?.sql || explain.isPending;
  const run = (verbose: boolean) => explain.mutate({ stat, verbose });

  return (
    <SplitButton
      mini
      isPending={isRunning}
      className="text-0.5xs"
      onSelect={(action) => {
        if (isDisabled) return;
        run(action === 'verbose');
      }}
      menus={[
        <DropdownItem key="standard" value="standard" isDisabled={isDisabled}>
          <Icon name={IconName.ScanSearch} size="sm" tone="dimmed" />
          Explain analyze
        </DropdownItem>,
        <DropdownItem key="verbose" value="verbose" isDisabled={isDisabled}>
          <Icon name={IconName.Code} size="sm" tone="dimmed" />
          Explain analyze verbose
        </DropdownItem>,
      ]}
    >
      <Tooltip>
        <TooltipTrigger>
          <Button
            variant="secondary"
            disabled={isDisabled}
            onClick={() => run(false)}
            className="invisible absolute right-full z-2 flex translate-x-px items-center gap-1 rounded-l-md rounded-r-none px-2 py-0.5 text-0.5xs whitespace-nowrap text-tertiary drop-shadow-[-20px_2px_4px_--theme(--background-color-muted/50%)] group-hover:visible"
          >
            <Icon
              name={IconName.ScanSearch}
              tone="dimmed"
              className="h-[0.9em] w-[0.9em] shrink-0"
            />
            {isRunning ? 'Running…' : 'Explain analyze'}
          </Button>
        </TooltipTrigger>
        <TooltipContent size="sm">
          Re-runs the slowest recorded execution with EXPLAIN ANALYZE and
          downloads the plan.
        </TooltipContent>
      </Tooltip>
    </SplitButton>
  );
}

export function stripRouterBaseFromHref(
  href: string,
  routerRoot: string,
): string {
  const suffixIndex = routerRoot.search(/[?#]/);
  const routerPath =
    suffixIndex === -1 ? routerRoot : routerRoot.slice(0, suffixIndex);
  const routerBase = routerPath.replace(/\/+$/, '');
  if (!routerBase || !href.startsWith(routerBase)) {
    return href;
  }
  const suffix = href.slice(routerBase.length);
  if (suffix === '') {
    return '/';
  }
  if (
    suffix.startsWith('/') ||
    suffix.startsWith('?') ||
    suffix.startsWith('#')
  ) {
    return suffix.startsWith('/') ? suffix : `/${suffix}`;
  }
  return href;
}

function PageLink({
  page,
  className,
}: {
  page: Pick<QueryPageStat, 'page' | 'href'> & { count?: number };
  className?: string;
}) {
  const routerRoot = useHref('/');
  const label = `${formatPageLabel(page.page)}${
    page.count !== undefined ? ` (${formatNumber(page.count)})` : ''
  }`;
  if (!page.href) {
    return <span className={className}>{label}</span>;
  }
  return (
    <Link
      href={stripRouterBaseFromHref(page.href, routerRoot)}
      variant="secondary"
      className={className}
    >
      {label}
    </Link>
  );
}

function renderStatsCell(
  stat: QueryStat,
  column: PanelTableColumn<StatsColumn>,
  now: number,
  explain: ReturnType<typeof useExplainAnalyze>,
) {
  switch (column.id) {
    case 'query':
      return (
        <Cell>
          <div className="flex min-w-0 items-baseline gap-2">
            <span className="max-w-[65%] min-w-0 shrink-0 font-mono text-xs text-secondary">
              <TruncateWithTooltip
                alwaysShow
                size="lg"
                copyText={queryTooltipCopyText(stat)}
                containerClassName="cursor-help"
                tooltipContent={<QueryTooltipContent stat={stat} />}
              >
                <span
                  className={HOVER_INDICATOR_CLASS}
                  data-query-pattern-trigger="true"
                >
                  <SqlText
                    sql={compactShape(stat)}
                    tables={stat.tables}
                    surface="neutral"
                  />
                </span>
              </TruncateWithTooltip>
            </span>
            <span className="flex min-w-0 flex-1 items-center gap-1.5 text-2xs text-subtle">
              <TruncateWithTooltip hideCopy tooltipContent={stat.description}>
                {stat.description}
              </TruncateWithTooltip>
              {stat.deprecated && (
                <Badge size="sm" intent="warning" className="shrink-0">
                  Deprecated
                </Badge>
              )}
            </span>
          </div>
        </Cell>
      );
    case 'pages': {
      const visible = stat.pages.slice(0, 2);
      const rest = stat.pages.slice(2);
      return (
        <Cell>
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
            {visible.map((page) => (
              <PageLink
                key={page.page}
                page={{ page: page.page, href: page.href }}
                className="whitespace-nowrap"
              />
            ))}
            {rest.length > 0 && (
              <HoverTooltip
                content={
                  <span className="block max-w-md text-xs">
                    {rest
                      .map(
                        (page) =>
                          `${formatPageLabel(page.page)} (${formatNumber(page.count)})`,
                      )
                      .join(', ')}
                  </span>
                }
              >
                <span className="shrink-0 text-subtle">+{rest.length}</span>
              </HoverTooltip>
            )}
          </div>
        </Cell>
      );
    }
    case 'engine': {
      const label = stat.engines
        .map(({ engine }) => formatEngine(engine))
        .join(' · ');
      if (!label) {
        return (
          <Cell>
            <span className="text-faint">–</span>
          </Cell>
        );
      }
      return (
        <Cell>
          {stat.engines.length > 1 ? (
            <HoverTooltip
              content={
                <span className="text-xs">
                  {stat.engines
                    .map(
                      ({ engine, count }) =>
                        `${formatEngine(engine)}: ${formatNumber(count)}`,
                    )
                    .join(', ')}
                </span>
              }
            >
              <span className={HOVER_INDICATOR_CLASS}>{label}</span>
            </HoverTooltip>
          ) : (
            <span>{label}</span>
          )}
        </Cell>
      );
    }
    case 'count':
      return <Cell numeric>{formatNumber(stat.count)}</Cell>;
    case 'p50':
    case 'p90':
      return <Cell numeric>{formatMs(stat[column.id])}</Cell>;
    case 'max':
      return (
        <Cell numeric>
          <span className="flex min-w-0 items-center justify-end gap-1">
            {stat.max?.timedOut && (
              <Icon
                name={IconName.TriangleAlert}
                size="xs"
                className="text-pending-subtle"
              />
            )}
            {formatMs(stat.max?.durationMs)}
          </span>
        </Cell>
      );
    case 'timeouts':
      return (
        <Cell numeric>
          <span
            className={
              stat.timeouts > 0
                ? 'font-medium text-pending-strong'
                : 'text-faint'
            }
          >
            {formatNumber(stat.timeouts)}
          </span>
        </Cell>
      );
    case 'lastExecuted':
      return (
        <Cell>
          <span
            className="text-xs whitespace-nowrap text-muted"
            title={new Date(stat.lastExecutedAt).toLocaleString()}
          >
            {formatAgo(now, stat.lastExecutedAt)}
          </span>
        </Cell>
      );
    case 'actions':
      return (
        <Cell overflow="visible">
          <div className="flex justify-end">
            <QueryActions stat={stat} explain={explain} />
          </div>
        </Cell>
      );
  }
}

function Component() {
  const baseUrl = useAdminBaseUrl();
  const getSnapshot = useCallback(
    () => getQueryStatsSnapshot(baseUrl),
    [baseUrl],
  );
  const stats = useSyncExternalStore(
    subscribeToQueryStats,
    getSnapshot,
    getSnapshot,
  );
  const filterSchema = useMemo(() => {
    const tables = [...new Set(stats.flatMap((stat) => stat.tables))]
      .sort((a, b) => a.localeCompare(b))
      .map((value) => ({ value, label: value }));
    const pages = new Map<string, string>();
    stats.forEach((stat) =>
      stat.pages.forEach(({ page }) => pages.set(page, formatPageLabel(page))),
    );
    const pageOptions = [...pages]
      .map(([value, label]) => ({ value, label }))
      .sort(
        (a, b) =>
          a.label.localeCompare(b.label) || a.value.localeCompare(b.value),
      );
    return [
      {
        id: 'tables',
        label: 'Tables',
        operations: [{ value: 'IN', label: 'is any of' }],
        type: 'STRING_LIST',
        options: tables,
      } satisfies QueryClauseSchema<'STRING_LIST'>,
      {
        id: 'pages',
        label: 'Pages',
        operations: [{ value: 'IN', label: 'is any of' }],
        type: 'STRING_LIST',
        options: pageOptions,
      } satisfies QueryClauseSchema<'STRING_LIST'>,
    ];
  }, [stats]);
  const filters = useFilterBuilder();
  const [sortDescriptor, setSortDescriptor] = useState<
    SortDescriptor | undefined
  >({ column: 'max', direction: 'descending' });
  const [now, setNow] = useState(() => Date.now());
  const explain = useExplainAnalyze();

  useEffect(() => {
    if (stats.length === 0) return;
    const interval = setInterval(() => setNow(Date.now()), 10_000);
    return () => clearInterval(interval);
  }, [stats.length]);

  const rows = useMemo(() => {
    const filtered = stats.filter((stat) =>
      matchesFilters(stat, filters.items),
    );
    if (!sortDescriptor) return filtered;
    const column = sortDescriptor.column as StatsColumn;
    const direction = sortDescriptor.direction === 'ascending' ? 1 : -1;
    return [...filtered].sort(
      (a, b) =>
        compareStats(a, b, column) * direction || a.id.localeCompare(b.id),
    );
  }, [filters.items, stats, sortDescriptor]);
  const exportStats = useCallback(() => {
    downloadTextFile(
      `query-stats-${fileTimestamp()}.json`,
      JSON.stringify(
        { exportedAt: new Date().toISOString(), queries: stats },
        null,
        2,
      ),
      'application/json',
    );
  }, [stats]);

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <ContentPanel>
        <ContentPanelToolbar variant="search">
          <div className="min-w-0 flex-auto">
            <FilterBuilder query={filters} schema={filterSchema} multiple>
              <AddFilterTrigger
                variant="toolbar"
                placeholder="Filter queries…"
                title="Query filters"
                onClear={
                  filters.items.length
                    ? () =>
                        filters.remove(...filters.items.map((item) => item.id))
                    : undefined
                }
                renderOption={(item) => (
                  <div className="flex items-baseline gap-2">
                    <span>{item.label}</span>
                    <span className="font-mono text-xs opacity-60">
                      {item.operations
                        .map((operation) => operation.label)
                        .join(' / ')}
                    </span>
                  </div>
                )}
              >
                {(props) => (
                  <FilterChip
                    {...props}
                    appearance="light"
                    showRemove
                    popoverPlacement="bottom"
                    valueClassName="max-w-56"
                  />
                )}
              </AddFilterTrigger>
            </FilterBuilder>
          </div>
          <Tooltip>
            <TooltipTrigger>
              <Button
                type="button"
                variant="icon"
                aria-label="Download all query stats as JSON"
                size="lg"
                onClick={exportStats}
                disabled={stats.length === 0}
              >
                <Icon name={IconName.Download} size="sm" />
              </Button>
            </TooltipTrigger>
            <TooltipContent size="sm">Download as JSON</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger>
              <Button
                type="button"
                variant="icon"
                aria-label="Clear recorded query stats"
                size="lg"
                onClick={() => clearQueryStats(baseUrl)}
                disabled={stats.length === 0}
              >
                <Icon name={IconName.Trash} size="sm" />
              </Button>
            </TooltipTrigger>
            <TooltipContent size="sm">Clear recorded stats</TooltipContent>
          </Tooltip>
        </ContentPanelToolbar>
        <ContentPanelBody bottomSpace>
          <ContentPanelSection flush>
            {explain.error ? (
              <div className="px-2 pt-2">
                <ErrorBanner error={explain.error as Error} />
              </div>
            ) : null}
            <PanelTable
              aria-label="Query stats"
              columns={STATS_COLUMNS}
              columnWidthsStorageKey="query-stats-user-col-widths"
              items={rows}
              numOfRows={Math.max(rows.length, 6)}
              sortDescriptor={sortDescriptor}
              onSortChange={setSortDescriptor}
              bodyDependencies={[
                now,
                explain.isPending,
                explain.variables?.stat.id,
              ]}
              rowDependencies={[
                now,
                explain.isPending,
                explain.variables?.stat.id,
              ]}
              emptyPlaceholder={
                <EmptyState
                  icon={IconName.Gauge}
                  title={
                    stats.length === 0
                      ? 'No queries recorded yet'
                      : 'No matching queries'
                  }
                  description={
                    stats.length === 0
                      ? 'Browse the UI and every SQL query it runs will show up here with duration percentiles.'
                      : 'No recorded query matches the current filters.'
                  }
                />
              }
              renderCell={(stat, column) =>
                renderStatsCell(stat, column, now, explain)
              }
              rowClassName="transition-none [content-visibility:auto]"
            />
          </ContentPanelSection>
        </ContentPanelBody>
      </ContentPanel>
    </div>
  );
}

export const queryStats = { Component };
