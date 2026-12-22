import type { FilterItem } from '@restate/data-access-admin-api-spec';
import type { QueryId } from '../../../queryDefinitions.js';
import { usesStatsTables } from '../../../uiFeatures.js';
import {
  DEPLOYMENT_STATS,
  SERVICE_STATS,
  VIRTUAL_OBJECT_STATS,
  keyClauses,
  selectFromIndex,
  sumEntriesFromStats,
  type IndexTable,
} from '../../indexes/index.js';
import type { QueryContext } from '../../shared.js';
import { filterToSql, type InvocationFilterV2 } from '../shared.js';
import {
  countStatsRows,
  filterStatsRows,
  summarizeStatsRows,
  type StatsRow,
} from './statsSummary.js';
import type { InvocationSummaryQueryResult } from './types.js';

function statsWhere<Key extends string>(
  columns: Readonly<Partial<Record<string, Key | null>>>,
  filters: InvocationFilterV2[],
) {
  const where: Partial<Record<Key, string[]>> = {};
  for (const filter of filters as FilterItem[]) {
    const column = columns[filter.field];
    const clause = column ? filterToSql(filter, column) : undefined;
    if (column && clause) where[column] = [...(where[column] ?? []), clause];
  }
  return where;
}

function statsSource<Row extends StatsRow, Key extends keyof Row & string>({
  table,
  id,
  columns,
  isPinned,
}: {
  table: IndexTable<Row, Key>;
  id: QueryId;
  columns: Readonly<Partial<Record<string, Key | null>>>;
  isPinned: (filters: InvocationFilterV2[]) => boolean;
}) {
  return {
    columns,
    isPinned,
    select: (context: QueryContext, filters: InvocationFilterV2[]) =>
      selectFromIndex(context, table, {
        where: statsWhere(columns, filters),
        id,
      }),
  };
}

const ROW_FILTER_FIELDS = new Set(['stage', 'status']);

const DEPLOYMENT_STATS_COLUMNS = {
  deployment: 'deployment_id',
  target_service_name: 'service_name',
} as const;

function pinnedValues(filters: InvocationFilterV2[], field: string) {
  const fieldFilters = (filters as FilterItem[]).filter(
    (filter) => filter.field === field,
  );
  const [filter] = fieldFilters;
  if (fieldFilters.length !== 1 || !filter) return undefined;
  const values =
    filter.type === 'STRING' && filter.operation === 'EQUALS'
      ? [filter.value]
      : filter.type === 'STRING_LIST' && filter.operation === 'IN'
        ? filter.value
        : undefined;
  return values?.filter((value): value is string => typeof value === 'string');
}

const SERVICE_STATS_COLUMNS = {
  target_service_name: 'service_name',
  target_handler_name: 'handler',
} as const;

const VIRTUAL_OBJECT_STATS_COLUMNS = {
  target_service_ty: null,
  target_service_name: 'service_name',
  scope: 'scope',
  target_service_key: 'key',
  target_handler_name: 'handler',
} as const;

const SERVICE_STATS_SOURCE = statsSource({
  table: SERVICE_STATS,
  id: 'stats/services',
  columns: SERVICE_STATS_COLUMNS,
  isPinned: () => true,
});

function selectsOnlyVirtualObjects(filters: InvocationFilterV2[]) {
  const types = pinnedValues(filters, 'target_service_ty');
  return types?.length === 1 && types[0] === 'virtual_object';
}

function sumVirtualObjectStats(
  context: QueryContext,
  where: ReturnType<
    typeof statsWhere<'service_name' | 'scope' | 'key' | 'handler'>
  >,
) {
  return sumEntriesFromStats(context, VIRTUAL_OBJECT_STATS, {
    by: ['service_name', 'handler', 'kind', 'stage', 'status'],
    where,
    id: 'stats/virtual-objects',
  });
}

async function selectVirtualObjectServiceStats(
  context: QueryContext,
  filters: InvocationFilterV2[],
) {
  const [statsRows, registered] = await Promise.all([
    SERVICE_STATS_SOURCE.select(context, filters),
    context.query('SELECT name, ty FROM sys_service', 'stats/service-types'),
  ]);
  const virtualObjects = new Set(
    (registered.rows as { name: string; ty: string }[])
      .filter(({ ty }) => ty === 'virtual_object')
      .map(({ name }) => name),
  );
  const otherServices = [
    ...new Set(
      statsRows
        .map(({ service_name }) => service_name)
        .filter((service) => !virtualObjects.has(service)),
    ),
  ];
  if (otherServices.length === 0) return statsRows;
  const where = statsWhere(VIRTUAL_OBJECT_STATS_COLUMNS, filters);
  const formerVirtualObjectRows = await sumVirtualObjectStats(context, {
    ...where,
    service_name: [
      ...(where.service_name ?? []),
      ...keyClauses(['service_name'], [otherServices]),
    ],
  });
  return [
    ...statsRows.filter(({ service_name }) => virtualObjects.has(service_name)),
    ...formerVirtualObjectRows,
  ];
}

const STATS_SOURCES = [
  SERVICE_STATS_SOURCE,
  statsSource({
    table: DEPLOYMENT_STATS,
    id: 'stats/deployments',
    columns: DEPLOYMENT_STATS_COLUMNS,
    isPinned: (filters) => pinnedValues(filters, 'deployment') !== undefined,
  }),
  {
    columns: { ...SERVICE_STATS_COLUMNS, target_service_ty: null },
    isPinned: selectsOnlyVirtualObjects,
    select: selectVirtualObjectServiceStats,
  },
  {
    columns: VIRTUAL_OBJECT_STATS_COLUMNS,
    isPinned: selectsOnlyVirtualObjects,
    select: (context: QueryContext, filters: InvocationFilterV2[]) =>
      sumVirtualObjectStats(
        context,
        statsWhere(VIRTUAL_OBJECT_STATS_COLUMNS, filters),
      ),
  },
];

type AnyStatsSource = (typeof STATS_SOURCES)[number];

function findStatsSource(
  context: Pick<QueryContext, 'features'>,
  filters: InvocationFilterV2[],
): AnyStatsSource | undefined {
  if (!usesStatsTables(context)) return undefined;
  return STATS_SOURCES.find(
    (source) =>
      filters.every(
        ({ field }) => ROW_FILTER_FIELDS.has(field) || field in source.columns,
      ) && source.isPinned(filters),
  );
}

export function canSummarizeInvocationsFromStats(
  context: Pick<QueryContext, 'features'>,
  filters: InvocationFilterV2[],
) {
  return findStatsSource(context, filters) !== undefined;
}

async function queryStatsRows(
  context: QueryContext,
  source: AnyStatsSource,
  filters: InvocationFilterV2[],
) {
  return filterStatsRows<StatsRow>(
    await source.select(context, filters),
    filters,
  );
}

export async function queryInvocationCountFromStats(
  context: QueryContext,
  filters: InvocationFilterV2[],
) {
  const source = findStatsSource(context, filters);
  if (!source) return undefined;
  const rows: StatsRow[] = await source.select(context, filters);
  return countStatsRows(
    filterStatsRows(
      rows.filter(({ kind }) => kind !== 'state-mutation'),
      filters,
    ),
  );
}

export async function queryInvocationSummaryFromStats(
  context: QueryContext,
  filters: InvocationFilterV2[],
  view: 'all' | 'stages' | 'live-stages' | 'breakdowns',
): Promise<InvocationSummaryQueryResult | undefined> {
  const source = findStatsSource(context, filters);
  if (!source) return undefined;
  return summarizeStatsRows(
    await queryStatsRows(context, source, filters),
    view,
  );
}

export async function queryInvocationDeploymentBucketsFromStats(
  context: QueryContext,
  filters: InvocationFilterV2[],
) {
  if (
    !usesStatsTables(context) ||
    !filters.every(
      ({ field }) =>
        ROW_FILTER_FIELDS.has(field) || field in DEPLOYMENT_STATS_COLUMNS,
    )
  ) {
    return undefined;
  }
  const rows = await selectFromIndex(context, DEPLOYMENT_STATS, {
    where: statsWhere(DEPLOYMENT_STATS_COLUMNS, filters),
    id: 'stats/deployments',
  });
  return summarizeStatsRows(
    filterStatsRows(rows, filters, (row) => row.deployment_id),
    'all',
  ).serviceBuckets.map(({ service, count, statusBuckets }) => ({
    deployment: service,
    count,
    statusBuckets,
  }));
}
