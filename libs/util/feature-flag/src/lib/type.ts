export const FEATURE_FLAGS = [
  'FEATURE_STATE_STORAGE_BREAKDOWN',

  'FEATURE_OPERATOR_QUERY_LEVEL',

  'FEATURE_INDEXES_V1',

  'FEATURE_NEW_OVERVIEW',

  'FEATURE_SCOPE_SWITCHER',
] as const;
export type FeatureFlag = (typeof FEATURE_FLAGS)[number];

export const QUERY_ENGINES = ['v1', 'v2'] as const;
export type QueryEngine = (typeof QUERY_ENGINES)[number];
