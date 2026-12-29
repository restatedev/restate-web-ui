export const INDEXES_V1_UI_FEATURE = 'indexes_v1';
export const SCOPE_SWITCHER_UI_FEATURE = 'scope_switcher';

export const STATS_SERVER_FEATURE = 'track_status_gauges';
export const STATS_TABLES_QUERY_ENGINE_FEATURE = 'query_engine.stats_tables';
export const QUERY_ENGINE_V2_DEFAULT_FEATURE = 'query_engine_v2_default';

export const UI_FEATURE_SERVER_FEATURES = {
  [INDEXES_V1_UI_FEATURE]: 'indexes_v1',
  [SCOPE_SWITCHER_UI_FEATURE]: STATS_TABLES_QUERY_ENGINE_FEATURE,
} as const;

type UiFeature = keyof typeof UI_FEATURE_SERVER_FEATURES;

const UI_FEATURE_PREFIX = 'ui:';

function usesUiFeature(
  context: { features: ReadonlySet<string> },
  feature: UiFeature,
) {
  return (
    context.features.has(UI_FEATURE_SERVER_FEATURES[feature]) &&
    context.features.has(`${UI_FEATURE_PREFIX}${feature}`)
  );
}

export function usesStatsTables(context: { features: ReadonlySet<string> }) {
  return (
    context.features.has(STATS_SERVER_FEATURE) ||
    context.features.has(STATS_TABLES_QUERY_ENGINE_FEATURE)
  );
}

export function usesScopeStats(context: { features: ReadonlySet<string> }) {
  return usesUiFeature(context, SCOPE_SWITCHER_UI_FEATURE);
}

export function usesIndexesV1(context: { features: ReadonlySet<string> }) {
  return usesUiFeature(context, INDEXES_V1_UI_FEATURE);
}

export const INVOCATION_STAGE_COLUMNS_FEATURE =
  'sys_invocation_status.stage_columns';

export const INVOCATION_STAGE_COLUMNS = [
  'stage',
  'effective_status',
  'completed',
  'transitioned_at',
] as const;

export const VQUEUE_TARGET_COLUMNS_FEATURE = 'sys_vqueues.target_columns';
export const VQUEUES_DISABLED_FEATURE = 'vqueues.disabled';

export const VQUEUE_TARGET_COLUMNS = [
  'target_service_name',
  'target_handler_name',
  'scope',
  'target_service_key',
  'limit_key',
] as const;

export const INVOCATION_AFFINITY_COLUMNS_FEATURE =
  'sys_invocation.affinity_columns';

export const INVOCATION_AFFINITY_COLUMNS = [
  'affinity_policy',
  'affinity_deployment_id',
] as const;

export const VQUEUE_AFFINITY_COLUMN_FEATURE = 'sys_vqueues.affinity_column';

export const VQUEUE_AFFINITY_COLUMNS = ['affinity_deployment'] as const;

const sqlColumnList = (columns: readonly string[]) =>
  columns.map((column) => `'${column}'`).join(', ');

export const SERVER_COLUMNS_QUERY = `SELECT table_name, column_name FROM information_schema.columns WHERE (table_name = 'sys_invocation_status' AND column_name IN (${sqlColumnList(INVOCATION_STAGE_COLUMNS)})) OR (table_name = 'sys_vqueues' AND column_name IN (${sqlColumnList([...VQUEUE_TARGET_COLUMNS, ...VQUEUE_AFFINITY_COLUMNS])})) OR (table_name = 'sys_invocation' AND column_name IN (${sqlColumnList(INVOCATION_AFFINITY_COLUMNS)}))`;

function hasColumns(
  rows: unknown,
  table: string,
  expectedColumns: readonly string[],
) {
  if (!Array.isArray(rows)) return false;
  const columns = new Set(
    rows
      .filter((row) => (row as { table_name?: unknown })?.table_name === table)
      .map((row) => (row as { column_name?: unknown })?.column_name),
  );
  return expectedColumns.every((column) => columns.has(column));
}

export function hasInvocationStageColumns(rows: unknown): boolean {
  return hasColumns(rows, 'sys_invocation_status', INVOCATION_STAGE_COLUMNS);
}

export function hasVqueueTargetColumns(rows: unknown): boolean {
  return hasColumns(rows, 'sys_vqueues', VQUEUE_TARGET_COLUMNS);
}

export function hasInvocationAffinityColumns(rows: unknown): boolean {
  return hasColumns(rows, 'sys_invocation', INVOCATION_AFFINITY_COLUMNS);
}

export function hasVqueueAffinityColumn(rows: unknown): boolean {
  return hasColumns(rows, 'sys_vqueues', VQUEUE_AFFINITY_COLUMNS);
}

export function usesInvocationStageColumns(context: {
  features: ReadonlySet<string>;
}) {
  return context.features.has(INVOCATION_STAGE_COLUMNS_FEATURE);
}

export function usesVqueueTargetColumns(context: {
  features: ReadonlySet<string>;
}) {
  return context.features.has(VQUEUE_TARGET_COLUMNS_FEATURE);
}

export function usesInvocationAffinityColumns(context: {
  features: ReadonlySet<string>;
}) {
  return context.features.has(INVOCATION_AFFINITY_COLUMNS_FEATURE);
}

export function usesVqueueAffinityColumn(context: {
  features: ReadonlySet<string>;
}) {
  return context.features.has(VQUEUE_AFFINITY_COLUMN_FEATURE);
}

export function withoutVqueueTargetColumns(features: ReadonlySet<string>) {
  return new Set(
    [...features].filter(
      (feature) => feature !== VQUEUE_TARGET_COLUMNS_FEATURE,
    ),
  );
}

export function usesQueryEngineV2(context: { features: ReadonlySet<string> }) {
  return context.features.has(QUERY_ENGINE_V2_DEFAULT_FEATURE);
}

export const INVOCATION_ENTRY_INDEX_FEATURES = [
  'indexes',
  QUERY_ENGINE_V2_DEFAULT_FEATURE,
  STATS_TABLES_QUERY_ENGINE_FEATURE,
] as const;

export function readsInvocationEntryIndexes(context: {
  features: ReadonlySet<string>;
}) {
  return INVOCATION_ENTRY_INDEX_FEATURES.every((feature) =>
    context.features.has(feature),
  );
}

export function readsInvocationStageIndexes(context: {
  features: ReadonlySet<string>;
}) {
  return (
    usesInvocationStageColumns(context) && readsInvocationEntryIndexes(context)
  );
}

export function withUiFeatures(features: Set<string>, uiFeatures: string[]) {
  return new Set([
    ...features,
    ...uiFeatures.map((feature) => `${UI_FEATURE_PREFIX}${feature}`),
  ]);
}
