export const UI_FEATURES_HEADER = 'x-restate-ui-features';
export const INDEXES_V1_UI_FEATURE = 'indexes_v1';

export const UI_FEATURE_SERVER_FEATURES = {
  [INDEXES_V1_UI_FEATURE]: 'indexes_v1',
} as const;

type UiFeature = keyof typeof UI_FEATURE_SERVER_FEATURES;

const UI_FEATURE_PREFIX = 'ui:';

export function getUiFeatures(headers: Headers): string[] {
  const raw = headers.get(UI_FEATURES_HEADER);
  return raw ? raw.split(',').filter(Boolean) : [];
}

function usesUiFeature(
  context: { features: ReadonlySet<string> },
  feature: UiFeature,
) {
  return (
    context.features.has(UI_FEATURE_SERVER_FEATURES[feature]) &&
    context.features.has(`${UI_FEATURE_PREFIX}${feature}`)
  );
}

export const STATS_SERVER_FEATURE = 'track_status_gauges';
export const STATS_TABLES_QUERY_ENGINE_FEATURE = 'query_engine.stats_tables';
export const QUERY_ENGINE_V2_DEFAULT_FEATURE = 'query_engine_v2_default';

export function usesStatsTables(context: { features: ReadonlySet<string> }) {
  return (
    context.features.has(STATS_SERVER_FEATURE) ||
    context.features.has(STATS_TABLES_QUERY_ENGINE_FEATURE)
  );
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

export const INVOCATION_STAGE_COLUMNS_QUERY = `SELECT column_name FROM information_schema.columns WHERE table_name = 'sys_invocation_status' AND column_name IN (${INVOCATION_STAGE_COLUMNS.map((column) => `'${column}'`).join(', ')})`;

export function hasInvocationStageColumns(rows: unknown): boolean {
  if (!Array.isArray(rows)) return false;
  const columns = new Set(
    rows.map((row) => (row as { column_name?: unknown })?.column_name),
  );
  return INVOCATION_STAGE_COLUMNS.every((column) => columns.has(column));
}

export function usesInvocationStageColumns(context: {
  features: ReadonlySet<string>;
}) {
  return context.features.has(INVOCATION_STAGE_COLUMNS_FEATURE);
}

const INDEXES_SERVER_FEATURE = 'indexes';
const QUERY_ENGINE_V2_DEFAULT_FEATURE = 'query_engine_v2_default';

export function readsInvocationEntryIndexes(context: {
  features: ReadonlySet<string>;
}) {
  return [
    INDEXES_SERVER_FEATURE,
    QUERY_ENGINE_V2_DEFAULT_FEATURE,
    STATS_TABLES_QUERY_ENGINE_FEATURE,
  ].every((feature) => context.features.has(feature));
}

export function withUiFeatures(features: Set<string>, uiFeatures: string[]) {
  return new Set([
    ...features,
    ...uiFeatures.map((feature) => `${UI_FEATURE_PREFIX}${feature}`),
  ]);
}
