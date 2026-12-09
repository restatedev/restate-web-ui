import type { components } from '@restate/data-access-admin-api-spec';
import type { QueryContext } from '../shared.js';
import { enrichInvocationFlowControl } from './list/enrichInvocationFlowControl.js';
import {
  loadInvocationLastFailures,
  withLastFailures,
} from './list/enrichInvocationLastFailure.js';
import {
  candidateSortValues,
  nextInvocationListCursor,
  rowsWithinCursor,
  sortRowsBySortValue,
} from './list/invocationListCursor.js';
import { loadVqueueInvocationsByIds } from './list/loadVqueueInvocationsByIds.js';
import { resolveLastErrorFilters } from './list/lastErrorFilter.js';
import { selectInvocationCandidatesV2 } from './selectInvocationCandidatesV2.js';
import {
  badRequest,
  INVOCATIONS_V2_LIMIT,
  normalizeInvocationStatusFilters,
} from './shared.js';

export type ListInvocationsV2Args =
  components['schemas']['ListInvocationsV2RequestBody'];
type ListInvocationsV2Response =
  components['schemas']['ListInvocationsV2Response'];

/**
 * Validates a list request, captures one timestamp for consistent computed
 * durations, and routes to VQueue or invocation status/state candidates.
 */
export async function listInvocationsV2(
  this: QueryContext,
  {
    filters: requestedFilters = [],
    sort,
    mode: requestedMode,
    after,
    includeFlowControl = false,
  }: ListInvocationsV2Args,
): Promise<Response> {
  const lastError = await resolveLastErrorFilters(
    this,
    normalizeInvocationStatusFilters(requestedFilters),
  );
  if ('error' in lastError) return badRequest(lastError.error);
  const { filters } = lastError;
  const selected = await selectInvocationCandidatesV2(this, {
    filters,
    sort,
    mode: requestedMode,
    after,
    includeInvocationDetails: false,
  });
  if ('error' in selected) return badRequest(selected.error);

  const requestTime = new Date().toISOString();
  const loaded = await loadVqueueInvocationsByIds(
    this,
    selected.rows,
    filters,
    selected.statusSelection,
    sort,
    requestTime,
  );
  const sourceSortValues = sort
    ? candidateSortValues(selected.rows, sort.field, loaded.sortValues)
    : loaded.sortValues;
  const loadedRows =
    sort && after && selected.needsCursorBound
      ? rowsWithinCursor(loaded.rows, sourceSortValues, sort.order, after)
      : loaded.rows;
  const rows = sort
    ? sortRowsBySortValue(loadedRows, sourceSortValues, sort.order)
    : loadedRows;
  const pageRows = rows.slice(0, INVOCATIONS_V2_LIMIT);
  const limitedRows = sort
    ? sortRowsBySortValue(pageRows, loaded.sortValues, sort.order)
    : pageRows;
  const limitedRowIds = new Set(limitedRows.map((row) => row.id));
  const statusChangedInvocationIds = loaded.statusChangedInvocationIds.filter(
    (id) => limitedRowIds.has(id),
  );
  const currentMatchingRowCount =
    limitedRows.length - statusChangedInvocationIds.length;
  const cappedCandidateHydrationWasIncomplete =
    selected.isCapped && currentMatchingRowCount < INVOCATIONS_V2_LIMIT;
  const isPartial =
    lastError.isPartial ||
    selected.mode.type === 'sampled' ||
    Boolean(selected.partial) ||
    cappedCandidateHydrationWasIncomplete;
  const next =
    sort && requestedMode?.type !== 'sampled'
      ? nextInvocationListCursor({
          rows,
          limit: INVOCATIONS_V2_LIMIT,
          sortValues: sourceSortValues,
          order: sort.order,
          after,
          readUpTo: selected.readUpTo,
        })
      : undefined;
  const [flowControlRows, lastFailures] = await Promise.all([
    includeFlowControl
      ? enrichInvocationFlowControl(this, limitedRows, requestTime)
      : limitedRows,
    loadInvocationLastFailures(this, limitedRows),
  ]);
  const enrichedRows = withLastFailures(flowControlRows, lastFailures);

  return Response.json({
    rows: enrichedRows,
    limit: INVOCATIONS_V2_LIMIT,
    mode: selected.mode.type,
    isPartial,
    ...(statusChangedInvocationIds.length > 0 && {
      statusChangedInvocationIds,
    }),
    ...(selected.partial && { partial: selected.partial }),
    ...(selected.mode.type === 'sampled' && {
      sample: {
        sampleSize: selected.mode.sampleSize,
      },
    }),
    ...(next && { next }),
  } satisfies ListInvocationsV2Response);
}
