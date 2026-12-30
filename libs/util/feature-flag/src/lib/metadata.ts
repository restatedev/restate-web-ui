import type { FeatureFlag } from './type';

export interface FeatureFlagMetadata {
  title: string;
  description: string;
  serverFeature?: string;
}

export const FEATURE_FLAG_METADATA: Record<FeatureFlag, FeatureFlagMetadata> = {
  FEATURE_STATE_STORAGE_BREAKDOWN: {
    title: 'State storage breakdown',
    description: 'Show state storage usage grouped by service.',
  },
  FEATURE_OPERATOR_QUERY_LEVEL: {
    title: 'Operator query level',
    description:
      'Send SQL queries to the admin API with the operator query level.',
  },
  FEATURE_INDEXES_V1: {
    title: 'Index tables',
    description:
      "Use the server's secondary index tables for invocation lists sorted by Last status change, Virtual Object details, and flow control.",
    serverFeature: 'indexes_v1',
  },
  FEATURE_NEW_OVERVIEW: {
    title: 'New Overview',
    description:
      'Show problems, completions and wait times on Overview. Needs Restate 1.8.2 or newer with query engine V2 as the default and indexes enabled.',
  },
  FEATURE_SCOPE_SWITCHER: {
    title: 'Scope switcher',
    description:
      'Pick a scope in the sidebar to see only its invocations, Workflow runs, Virtual Objects, VQueues and limit counters.',
  },
};
