import type {
  InvocationFilterV2,
  InvocationListCursorV2,
  InvocationSortV2,
  InvocationStatusV2,
} from '../shared.js';
import type { VqueueStatus } from '../../../convertInvocation.js';
import type { VqueueStage } from '../../../invocationStatuses.js';

export type { VqueueStage } from '../../../invocationStatuses.js';

export type InvocationCandidateRow = {
  id: string;
  created_at?: string;
  transitioned_at?: string;
  raw_status?: string;
  completion_result?: string;
  completion_failure?: string;
};

export type InvocationCandidate = InvocationCandidateRow & {
  requiresVqueueEntry?: boolean;
  refinesStatusFromVqueue?: boolean;
  matchedStatusAtSelection?: boolean;
};

export type InvocationStatusSelection =
  | { type: 'all' }
  | { type: 'selected'; statuses: Set<InvocationStatusV2> };

export type InvocationStatusSource = {
  from?: string;
  conditions: string[];
};

type CandidateQuery = {
  filters: InvocationFilterV2[];
  statuses: InvocationStatusV2[] | undefined;
  sort: InvocationSortV2 | undefined;
  after?: InvocationListCursorV2;
};

export type SysInvocationStatusQueryPlan = CandidateQuery & {
  source: 'sys_invocation_status';
  invocationStatusSource?: InvocationStatusSource;
};

export type BestEffortSysInvocationStatusQueryPlan = CandidateQuery & {
  source: 'best_effort_sys_invocation_status';
  statuses: InvocationStatusV2[];
  invocationStatusSource?: InvocationStatusSource;
};

export type SysVqueuesQueryPlan = CandidateQuery & {
  source: 'sys_vqueues';
  invocationStatusFilters?: InvocationFilterV2[];
};

export type SysVqueueMetaAndVqueuesQueryPlan = CandidateQuery & {
  source: 'sys_vqueue_meta_and_sys_vqueues';
};

export type InvocationCandidateQueryPlan =
  | SysInvocationStatusQueryPlan
  | BestEffortSysInvocationStatusQueryPlan
  | SysVqueuesQueryPlan
  | SysVqueueMetaAndVqueuesQueryPlan;

type FullInvocationCandidateSourcePlan<
  Query extends InvocationCandidateQueryPlan,
> = Query & {
  coverage: 'full';
};

type PartialInvocationCandidateSourcePlan<
  Query extends InvocationCandidateQueryPlan,
> = Query & {
  coverage: 'partial';
  statuses: InvocationStatusV2[];
};

type InvocationCandidateSourcePlanFor<
  Query extends InvocationCandidateQueryPlan,
> =
  | FullInvocationCandidateSourcePlan<Query>
  | PartialInvocationCandidateSourcePlan<Query>
  | { source: Query['source']; coverage: 'none' };

export type SysInvocationStatusSourcePlan =
  InvocationCandidateSourcePlanFor<SysInvocationStatusQueryPlan>;
export type BestEffortSysInvocationStatusSourcePlan =
  InvocationCandidateSourcePlanFor<BestEffortSysInvocationStatusQueryPlan>;
export type SysVqueuesSourcePlan =
  InvocationCandidateSourcePlanFor<SysVqueuesQueryPlan>;
export type SysVqueueMetaAndVqueuesSourcePlan =
  InvocationCandidateSourcePlanFor<SysVqueueMetaAndVqueuesQueryPlan>;

export type InvocationCandidateSourcePlan =
  | SysInvocationStatusSourcePlan
  | BestEffortSysInvocationStatusSourcePlan
  | SysVqueuesSourcePlan
  | SysVqueueMetaAndVqueuesSourcePlan;

export type ExecutableInvocationCandidateSourcePlan = Exclude<
  InvocationCandidateSourcePlan,
  { coverage: 'none' }
>;

export type FallbackSourcePlan =
  | SysInvocationStatusSourcePlan
  | BestEffortSysInvocationStatusSourcePlan;

export type VqueueListQueryPlan = {
  statusSelection: InvocationStatusSelection;
  sourcePlans: InvocationCandidateSourcePlan[];
  fallbackPlan: FallbackSourcePlan;
  error?: string;
};

export type VqueueListPartialResult =
  | {
      reason: 'vqueue-limit';
      queueLimit: number;
    }
  | {
      reason: 'candidate-limit';
      candidateLimit: number;
    };

export type VqueueRow = VqueueStatus & {
  entry_id: string;
  entry_kind?: string;
  vqueue_id?: string;
  stage: VqueueStage;
  status: string;
  created_at?: string;
  transitioned_at?: string;
};
