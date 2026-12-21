import type { RawInvocation } from '@restate/data-access-admin-api-spec';
import { convertInvocationV2 } from '../../../convertInvocation.js';
import { getInvocationStatusFromVqueue } from '../../../invocationStatuses.js';
import { VQUEUES_DISABLED_FEATURE } from '../../../uiFeatures.js';
import { toVqueueEntry } from '../../virtualObjectEntries.js';
import { entryTablesSupportFilters } from './transitionSort.js';
import { isInvocationId, type QueryContext } from '../../shared.js';
import { getInvocationListFieldOnTable } from '../invocationListFields.js';
import {
  STATUSES_RESOLVED_FROM_VQUEUE,
  type InvocationFilterV2,
  type InvocationSortV2,
} from '../shared.js';
import { queryInvocationRowsByIds } from './queryInvocationRowsByIds.js';
import { queryVqueueEntryStatusRowsByIds } from './queryVqueueEntryStatusRowsByIds.js';
import type {
  InvocationCandidate,
  InvocationStatusSelection,
  VqueueRow,
} from './types.js';

function columnValue(row: object | undefined, column: string | undefined) {
  const value = column
    ? (row as Record<string, unknown> | undefined)?.[column]
    : undefined;
  return typeof value === 'string' ? value : undefined;
}

/** Loads details and VQueue overlays in parallel, then rechecks every filter. */
export async function loadVqueueInvocationsByIds(
  context: QueryContext,
  candidates: InvocationCandidate[],
  filters: InvocationFilterV2[],
  statusSelection: InvocationStatusSelection,
  sort: InvocationSortV2 | undefined,
  requestTime: string,
) {
  if (candidates.length === 0) {
    return {
      rows: [],
      statusChangedInvocationIds: [],
      sortValues: new Map<string, string>(),
    };
  }
  const ids = candidates.map((candidate) => candidate.id);
  const invocationIds = ids.filter(isInvocationId);
  const includesEntries = entryTablesSupportFilters(
    filters.map(({ field }) => field),
  );
  const nonStatusFilters = filters.filter(
    (filter) => filter.field !== 'status',
  );
  const invocationSort =
    sort && getInvocationListFieldOnTable(sort.field, 'sys_invocation')
      ? sort
      : undefined;
  const vqueueSort = sort && !invocationSort ? sort : undefined;
  const usesVqueues = !context.features.has(VQUEUES_DISABLED_FEATURE);
  const [{ rows: invocationRows }, { rows: vqueueRows }] = await Promise.all([
    invocationIds.length > 0
      ? queryInvocationRowsByIds(
          context,
          invocationIds,
          nonStatusFilters,
          invocationSort,
        )
      : { rows: [] },
    usesVqueues
      ? queryVqueueEntryStatusRowsByIds(context, ids, filters, vqueueSort)
      : { rows: [] },
  ]);
  const rawInvocations = invocationRows as RawInvocation[];
  const vqueueEntries = vqueueRows as VqueueRow[];
  const invocationsById = new Map(
    rawInvocations.map((row) => [row.id as string, row]),
  );
  const vqueuesById = new Map(vqueueEntries.map((row) => [row.entry_id, row]));
  const candidatesById = new Map(
    candidates.map((candidate) => [candidate.id, candidate]),
  );
  const sortValues = new Map<string, string>();
  if (sort) {
    const invocationColumn = invocationSort
      ? getInvocationListFieldOnTable(sort.field, 'sys_invocation')?.column
      : undefined;
    const vqueueColumn = getInvocationListFieldOnTable(
      sort.field,
      'sys_vqueue_entry_status',
    )?.column;
    for (const id of ids) {
      const value =
        columnValue(invocationsById.get(id), invocationColumn) ??
        columnValue(vqueuesById.get(id), vqueueColumn);
      if (value !== undefined) sortValues.set(id, value);
    }
  }
  const orderedHydrationIds = invocationSort
    ? rawInvocations.map((row) => row.id as string)
    : vqueueSort
      ? vqueueEntries.map((row) => row.entry_id)
      : ids;
  const orderedIds = Array.from(new Set([...orderedHydrationIds, ...ids]));

  const rows: (
    | ReturnType<typeof convertInvocationV2>
    | ReturnType<typeof toVqueueEntry>
  )[] = [];
  const statusChangedInvocationIds: string[] = [];
  for (const id of orderedIds) {
    const candidate = candidatesById.get(id);
    if (!candidate) continue;
    const vqueue = vqueuesById.get(id);
    if (!isInvocationId(id)) {
      const status = vqueue && getInvocationStatusFromVqueue(vqueue);
      if (
        !includesEntries ||
        !vqueue ||
        (statusSelection.type === 'selected' &&
          (!status || !statusSelection.statuses.has(status)))
      ) {
        continue;
      }
      rows.push(toVqueueEntry(id, { ...vqueue, kind: vqueue.entry_kind }));
      continue;
    }
    const raw = invocationsById.get(id);
    if (!raw || (candidate.requiresVqueueEntry && !vqueue)) continue;
    const invocation = convertInvocationV2(raw, vqueue, requestTime);
    if (
      statusSelection.type === 'selected' &&
      !statusSelection.statuses.has(invocation.status)
    ) {
      if (!candidate.matchedStatusAtSelection) continue;
      statusChangedInvocationIds.push(id);
    }
    if (
      usesVqueues &&
      !vqueue &&
      candidate.refinesStatusFromVqueue &&
      STATUSES_RESOLVED_FROM_VQUEUE.has(invocation.status)
    ) {
      continue;
    }
    rows.push(invocation);
  }
  return { rows, statusChangedInvocationIds, sortValues };
}
