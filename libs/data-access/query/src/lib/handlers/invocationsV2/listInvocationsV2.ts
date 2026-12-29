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
import type { InvocationStatusSource } from './list/types.js';
import { selectInvocationCandidatesV2 } from './selectInvocationCandidatesV2.js';
import {
  badRequest,
  INVOCATIONS_V2_LIMIT,
  normalizeInvocationStatusFilters,
  resolveInvocationModeV2,
} from './shared.js';

export type ListInvocationsV2Args =
  components['schemas']['ListInvocationsV2RequestBody'];
type ListInvocationsV2Response =
  components['schemas']['ListInvocationsV2Response'];

/**
 * Validates a list request, captures one timestamp for consistent computed
 * durations, and routes to VQueue or invocation status/state candidates.
 */
export async function readInvocationListV2(
  context: QueryContext,
  {
    filters: requestedFilters = [],
    sort,
    mode: requestedMode,
    after,
    includeFlowControl = false,
  }: ListInvocationsV2Args,
  invocationStatusSource?: InvocationStatusSource,
): Promise<ListInvocationsV2Response | { error: string }> {
  const filters = normalizeInvocationStatusFilters(requestedFilters);
  const selected = await selectInvocationCandidatesV2(context, {
    filters,
    sort,
    mode: requestedMode,
    after,
    includeInvocationDetails: false,
    invocationStatusSource,
  });
  if ('error' in selected) return selected;

  const requestTime = new Date().toISOString();
  const loaded = await loadVqueueInvocationsByIds(
    context,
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
    selected.mode.type === 'sampled' ||
    Boolean(selected.partial) ||
    cappedCandidateHydrationWasIncomplete;
  const next =
    sort &&
    resolveInvocationModeV2(requestedMode, filters).mode?.type === 'exact'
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
      ? enrichInvocationFlowControl(context, limitedRows, requestTime)
      : limitedRows,
    loadInvocationLastFailures(context, limitedRows),
  ]);
  const enrichedRows = withLastFailures(flowControlRows, lastFailures);

  return {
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
  };
}

export async function listInvocationsV2(
  this: QueryContext,
  args: ListInvocationsV2Args,
): Promise<Response> {
  const list = await readInvocationListV2(this, args);
  return 'error' in list ? badRequest(list.error) : Response.json(list);
}
