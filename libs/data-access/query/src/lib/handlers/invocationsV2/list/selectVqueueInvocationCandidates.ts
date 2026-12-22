import {
  BEST_EFFORT_INVOCATION_CANDIDATE_LIMIT,
  type QueryContext,
} from '../../shared.js';
import {
  INVOCATIONS_V2_LIMIT,
  INVOCATION_STATUSES,
  STATUSES_RESOLVED_FROM_VQUEUE,
  type InvocationListCursorV2,
  type InvocationSortV2,
  type ResolvedInvocationModeV2,
} from '../shared.js';
import { queryBestEffortCandidatesFromSysInvocationStatus } from './queryBestEffortCandidatesFromSysInvocationStatus.js';
import { queryCandidatesFromSysInvocationStatus } from './queryCandidatesFromSysInvocationStatus.js';
import { queryCandidatesFromSysVqueueMetaAndSysVqueues } from './queryCandidatesFromSysVqueueMetaAndSysVqueues.js';
import { queryCandidatesFromSysVqueues } from './queryCandidatesFromSysVqueues.js';
import { readUpToSortValue } from './invocationListCursor.js';
import { readModeOfSources } from './semiJoinReadMode.js';
import type {
  ExecutableInvocationCandidateSourcePlan,
  InvocationCandidate,
  InvocationCandidateQueryPlan,
  VqueueListPartialResult,
  VqueueListQueryPlan,
} from './types.js';

export function sourcePlansToExecute(
  queryPlan: VqueueListQueryPlan,
  sort: InvocationSortV2 | undefined,
):
  | { sourcePlans: ExecutableInvocationCandidateSourcePlan[] }
  | { error: string } {
  const fullPlans = queryPlan.sourcePlans.filter(
    (sourcePlan): sourcePlan is ExecutableInvocationCandidateSourcePlan =>
      sourcePlan.coverage === 'full',
  );
  const fullPlan =
    fullPlans.find(
      (sourcePlan) =>
        sourcePlan.source === 'sys_vqueues' &&
        !sourcePlan.invocationStatusFilters,
    ) ??
    fullPlans.find(
      (sourcePlan) => sourcePlan.source === 'sys_invocation_status',
    ) ??
    fullPlans.find(
      (sourcePlan) => sourcePlan.source === 'sys_vqueue_meta_and_sys_vqueues',
    ) ??
    fullPlans.find((sourcePlan) => sourcePlan.source === 'sys_vqueues');
  if (fullPlan) return { sourcePlans: [fullPlan] };

  const requestedStatuses = new Set(
    queryPlan.statusSelection.type === 'all'
      ? INVOCATION_STATUSES
      : queryPlan.statusSelection.statuses,
  );
  const sourcePlans: ExecutableInvocationCandidateSourcePlan[] = [];
  for (const sourcePlan of queryPlan.sourcePlans) {
    if (sourcePlan.coverage !== 'partial') continue;
    const coveredStatuses = sourcePlan.statuses;
    if (!coveredStatuses.some((status) => requestedStatuses.has(status))) {
      continue;
    }
    sourcePlans.push(sourcePlan);
    for (const status of coveredStatuses) requestedStatuses.delete(status);
    if (requestedStatuses.size === 0) break;
  }
  if (requestedStatuses.size === 0) return { sourcePlans };

  if (queryPlan.fallbackPlan.coverage === 'full') {
    return { sourcePlans: [queryPlan.fallbackPlan] };
  }

  if (sort?.field === 'transitioned_at') {
    return {
      error: [...requestedStatuses].some((status) =>
        STATUSES_RESOLVED_FROM_VQUEUE.has(status),
      )
        ? 'transitioned_at cannot be combined with the requested filters'
        : 'transitioned_at requires filters and statuses that expose transition timestamps',
    };
  }
  return {
    error:
      'No query source can satisfy all requested filters, statuses, and sort',
  };
}

async function queryCandidates(
  context: QueryContext,
  query: InvocationCandidateQueryPlan,
  mode: ResolvedInvocationModeV2,
  includeInvocationDetails = false,
  limit = INVOCATIONS_V2_LIMIT,
): Promise<{
  candidates: InvocationCandidate[];
  isCapped: boolean;
  partial?: VqueueListPartialResult;
  mode?: ResolvedInvocationModeV2;
}> {
  switch (query.source) {
    case 'best_effort_sys_invocation_status': {
      const candidateLimit = Math.max(
        limit,
        BEST_EFFORT_INVOCATION_CANDIDATE_LIMIT,
      );
      const result = await queryBestEffortCandidatesFromSysInvocationStatus(
        context,
        query,
        mode,
        includeInvocationDetails,
        candidateLimit,
      );
      const isCapped = result.rows.length === candidateLimit;
      return {
        candidates: result.rows.map((row) => ({
          ...row,
          refinesStatusFromVqueue: true,
        })),
        isCapped,
        ...(isCapped && {
          partial: {
            reason: 'candidate-limit' as const,
            candidateLimit,
          },
        }),
      };
    }

    case 'sys_invocation_status': {
      const result = await queryCandidatesFromSysInvocationStatus(
        context,
        query,
        mode,
        limit,
      );
      return {
        candidates: result.rows,
        isCapped: result.rows.length >= limit,
      };
    }

    case 'sys_vqueues': {
      const result = await queryCandidatesFromSysVqueues(
        context,
        query,
        mode,
        limit,
      );
      return {
        candidates: result.rows.map((row) => ({
          ...row,
          requiresVqueueEntry: true,
          matchedStatusAtSelection: query.statuses !== undefined,
        })),
        isCapped: result.rows.length >= limit,
        partial: result.partial,
        mode: result.mode,
      };
    }

    case 'sys_vqueue_meta_and_sys_vqueues': {
      const result = await queryCandidatesFromSysVqueueMetaAndSysVqueues(
        context,
        query,
        mode,
        limit,
      );
      return {
        candidates: result.rows.map((row) => ({
          ...row,
          requiresVqueueEntry: true,
          matchedStatusAtSelection: query.statuses !== undefined,
        })),
        isCapped: result.rows.length >= limit,
        partial: result.partial,
        mode: result.mode,
      };
    }
  }
}

export async function selectVqueueInvocationCandidates(
  context: QueryContext,
  queryPlan: VqueueListQueryPlan,
  sort: InvocationSortV2 | undefined,
  mode: ResolvedInvocationModeV2,
  {
    includeInvocationDetails,
    limit = INVOCATIONS_V2_LIMIT,
    after,
  }: {
    includeInvocationDetails: boolean;
    limit?: number;
    after?: InvocationListCursorV2;
  },
): Promise<
  | {
      rows: InvocationCandidate[];
      isCapped: boolean;
      readUpTo?: string;
      partial?: VqueueListPartialResult;
      mode: ResolvedInvocationModeV2;
    }
  | { error: string }
> {
  if (queryPlan.error) return { error: queryPlan.error };
  const selected = sourcePlansToExecute(queryPlan, sort);
  if ('error' in selected) return selected;
  if (selected.sourcePlans.length === 0) {
    return { rows: [], isCapped: false, mode };
  }

  const runSourcePlans = (
    sourcePlans: ExecutableInvocationCandidateSourcePlan[],
  ) =>
    Promise.all(
      sourcePlans.map((sourcePlan) =>
        queryCandidates(
          context,
          after ? { ...sourcePlan, after } : sourcePlan,
          mode,
          includeInvocationDetails,
          limit,
        ),
      ),
    );
  let queryResults = await runSourcePlans(selected.sourcePlans);
  const { fallbackPlan } = queryPlan;
  if (
    includeInvocationDetails &&
    fallbackPlan.coverage === 'full' &&
    !selected.sourcePlans.includes(fallbackPlan) &&
    queryResults.some(({ partial }) => partial)
  ) {
    queryResults = await runSourcePlans([fallbackPlan]);
  }
  const candidatesById = new Map<string, InvocationCandidate>();
  for (const { candidates } of queryResults) {
    for (const candidate of candidates) {
      if (!candidatesById.has(candidate.id)) {
        candidatesById.set(candidate.id, candidate);
      }
    }
  }
  const partial = queryResults.find((result) => result.partial)?.partial;
  const readUpTo = readUpToSortValue(
    queryResults
      .filter((result) => result.isCapped)
      .map((result) => result.candidates),
    sort,
  );
  return {
    rows: [...candidatesById.values()],
    isCapped: queryResults.some((result) => result.isCapped),
    mode: readModeOfSources(
      mode,
      queryResults.map((result) => result.mode),
    ),
    ...(readUpTo !== undefined && { readUpTo }),
    ...(partial && { partial }),
  };
}
