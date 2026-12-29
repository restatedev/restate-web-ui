import {
  BEST_EFFORT_INVOCATION_CANDIDATE_LIMIT,
  type QueryContext,
} from '../shared.js';
import {
  getInvocationStatusFromVqueue,
  type InvocationStatus,
} from '../../invocationStatuses.js';
import { createVqueueListQueryPlan } from './list/createVqueueListQueryPlan.js';
import { selectVqueueInvocationCandidates } from './list/selectVqueueInvocationCandidates.js';
import { queryVqueueCandidateStatusesByIds } from './list/queryVqueueCandidateStatusesByIds.js';
import { selectInvocationCandidatesFromIndexes } from './list/indexedInvocationCandidates.js';
import {
  candidateSortValues,
  readUpToSortValue,
  sortRowsBySortValue,
} from './list/invocationListCursor.js';
import { invocationIdsMatchingEntryFilters } from './list/invocationIdFilters.js';
import type {
  InvocationCandidate,
  InvocationStatusSelection,
  InvocationStatusSource,
  VqueueListPartialResult,
} from './list/types.js';
import {
  INVOCATIONS_V2_LIMIT,
  resolveInvocationModeV2,
  type InvocationFilterV2,
  type InvocationListCursorV2,
  type InvocationModeV2,
  type InvocationSortV2,
  type ResolvedInvocationModeV2,
  validateInvocationCursorV2,
  validateInvocationFieldsForServer,
  validateInvocationFiltersV2,
  validateInvocationSortV2,
} from './shared.js';

type SelectInvocationCandidatesV2Args = {
  filters?: InvocationFilterV2[];
  sort?: InvocationSortV2;
  mode?: InvocationModeV2;
  after?: InvocationListCursorV2;
  includeInvocationDetails: boolean;
  limit?: number;
  invocationStatusSource?: InvocationStatusSource;
};

export type SelectInvocationCandidatesV2Result =
  | {
      rows: InvocationCandidate[];
      limit: number;
      isCapped: boolean;
      mode: ResolvedInvocationModeV2;
      statusSelection: InvocationStatusSelection;
      readUpTo?: string;
      partial?: VqueueListPartialResult;
      needsCursorBound?: boolean;
    }
  | { error: string };

function storedCandidateStatus(
  candidate: InvocationCandidate,
): InvocationStatus | undefined {
  switch (candidate.raw_status) {
    case 'inboxed':
      return 'new';
    case 'completed': {
      if (candidate.completion_result === 'success') return 'succeeded';
      const failure = candidate.completion_failure?.toLowerCase();
      if (failure === '[409] killed') return 'killed';
      if (failure === '[409] canceled' || failure === '[409] cancelled') {
        return 'cancelled';
      }
      return candidate.completion_result === 'failure' ? 'failed' : undefined;
    }
    case 'scheduled':
    case 'suspended':
    case 'paused':
      return candidate.raw_status;
    default:
      return undefined;
  }
}

async function refineBestEffortCandidates(
  context: QueryContext,
  candidates: InvocationCandidate[],
  statusSelection: InvocationStatusSelection,
) {
  if (statusSelection.type === 'all') return candidates;
  const candidatesToRefine = candidates.filter(
    ({ refinesStatusFromVqueue }) => refinesStatusFromVqueue,
  );
  if (candidatesToRefine.length === 0) return candidates;
  const ids = candidatesToRefine.map(({ id }) => id);
  const results = await Promise.all(
    Array.from(
      {
        length: Math.ceil(ids.length / BEST_EFFORT_INVOCATION_CANDIDATE_LIMIT),
      },
      (_, index) =>
        queryVqueueCandidateStatusesByIds(
          context,
          ids.slice(
            index * BEST_EFFORT_INVOCATION_CANDIDATE_LIMIT,
            (index + 1) * BEST_EFFORT_INVOCATION_CANDIDATE_LIMIT,
          ),
        ),
    ),
  );
  const statusesById = new Map(
    results.flatMap(({ rows }) =>
      rows.map(
        (row) => [row.entry_id, getInvocationStatusFromVqueue(row)] as const,
      ),
    ),
  );
  return candidates.filter((candidate) => {
    if (!candidate.refinesStatusFromVqueue) return true;
    const status =
      statusesById.get(candidate.id) ?? storedCandidateStatus(candidate);
    return status !== undefined && statusSelection.statuses.has(status);
  });
}

export async function selectInvocationCandidatesV2(
  context: QueryContext,
  {
    filters = [],
    sort,
    mode: requestedMode,
    after,
    includeInvocationDetails,
    limit = INVOCATIONS_V2_LIMIT,
    invocationStatusSource,
  }: SelectInvocationCandidatesV2Args,
): Promise<SelectInvocationCandidatesV2Result> {
  const filterError = validateInvocationFiltersV2(filters);
  if (filterError) return { error: filterError };
  const sortError = validateInvocationSortV2(sort);
  if (sortError) return { error: sortError };

  const { mode, error: modeError } = resolveInvocationModeV2(
    requestedMode,
    filters,
  );
  if (modeError || !mode) return { error: modeError ?? 'Invalid mode' };
  const cursorError = validateInvocationCursorV2(after, sort, mode);
  if (cursorError) return { error: cursorError };
  const shownIds = new Set(after?.ids);
  const isNew = ({ id }: InvocationCandidate) => !shownIds.has(id);
  const candidateLimit = limit + shownIds.size;

  const fieldAvailabilityError = validateInvocationFieldsForServer(
    filters,
    sort,
    ['sys_vqueues', 'sys_vqueue_meta', 'sys_invocation_status'],
  );
  if (fieldAvailabilityError) return { error: fieldAvailabilityError };

  const queryPlan = createVqueueListQueryPlan(
    filters,
    sort,
    context.features,
    invocationStatusSource,
  );
  const invocationIds = await invocationIdsMatchingEntryFilters(
    context,
    filters,
  );
  if (invocationIds) {
    return {
      rows: invocationIds.map((id) => ({ id })).filter(isNew),
      limit,
      isCapped: false,
      mode,
      statusSelection: queryPlan.statusSelection,
      needsCursorBound: true,
    };
  }
  const indexedCandidates = invocationStatusSource
    ? undefined
    : await selectInvocationCandidatesFromIndexes(
        context,
        filters,
        sort,
        candidateLimit,
        after,
      );
  if (indexedCandidates) {
    const isCapped = indexedCandidates.length >= candidateLimit;
    const readUpTo = isCapped
      ? readUpToSortValue([indexedCandidates], sort)
      : undefined;
    return {
      rows: indexedCandidates.filter(isNew),
      limit,
      isCapped,
      ...(readUpTo !== undefined && { readUpTo }),
      mode: { type: 'exact' },
      statusSelection: queryPlan.statusSelection,
    };
  }
  const result = await selectVqueueInvocationCandidates(
    context,
    queryPlan,
    sort,
    mode,
    { includeInvocationDetails, limit: candidateLimit, after },
  );
  if ('error' in result) return result;
  const newCandidates = result.rows.filter(isNew);
  const candidates = includeInvocationDetails
    ? await refineBestEffortCandidates(
        context,
        newCandidates,
        queryPlan.statusSelection,
      )
    : newCandidates;
  return {
    rows:
      includeInvocationDetails && sort?.field === 'created_at'
        ? sortRowsBySortValue(
            candidates,
            candidateSortValues(candidates, sort.field, new Map()),
            sort.order,
          )
        : candidates,
    limit,
    isCapped: result.isCapped,
    ...(result.readUpTo !== undefined && { readUpTo: result.readUpTo }),
    mode: result.mode,
    statusSelection: queryPlan.statusSelection,
    ...(result.partial && { partial: result.partial }),
  };
}
