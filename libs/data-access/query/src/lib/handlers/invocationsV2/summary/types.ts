import type { InvocationStatus } from '../../../invocationStatuses.js';
import type {
  InvocationSummaryStageV2,
  ResolvedInvocationModeV2,
} from '../shared.js';

export type InvocationStatusSummaryBucket = {
  key: string;
  label: string;
  statuses: InvocationStatus[];
  count: number;
};

export type InvocationStageSummaryBucket = {
  key: InvocationSummaryStageV2;
  label: string;
  statuses: InvocationStatus[];
  count: number;
  breakdownIsPartial: boolean;
  breakdownCoverage: 'full' | 'coarse' | 'missing';
  breakdownCanRefine: boolean;
};

export type InvocationServiceSummaryBucket = {
  service: string;
  count: number;
  statusBuckets: InvocationStatusSummaryBucket[];
  statusBreakdown?: InvocationStatusSummaryBucket[];
  handlerBuckets?: {
    handler: string;
    count: number;
    statusBuckets: InvocationStatusSummaryBucket[];
  }[];
};

export type InvocationSummaryQueryResult = {
  stageBuckets: InvocationStageSummaryBucket[];
  stageCountsArePartial: boolean;
  statusBuckets: InvocationStatusSummaryBucket[];
  serviceBuckets: InvocationServiceSummaryBucket[];
  isPartial: boolean;
  mode?: ResolvedInvocationModeV2;
};
