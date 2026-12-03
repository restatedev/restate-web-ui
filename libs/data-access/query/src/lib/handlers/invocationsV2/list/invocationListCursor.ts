import type { InvocationListCursorV2, InvocationSortV2 } from '../shared.js';
import type { InvocationCandidate } from './types.js';

type SortValues = ReadonlyMap<string, string>;
type SortOrder = InvocationSortV2['order'];

function timeOf(sortValues: SortValues, id: string) {
  const value = sortValues.get(id);
  return value === undefined ? undefined : Date.parse(value);
}

function furthestValue(
  values: Iterable<string | undefined>,
  order: SortOrder,
) {
  let furthest: { value: string; time: number } | undefined;
  for (const value of values) {
    if (value === undefined) continue;
    const time = Date.parse(value);
    if (
      !furthest ||
      (order === 'ASC' ? time > furthest.time : time < furthest.time)
    ) {
      furthest = { value, time };
    }
  }
  return furthest?.value;
}

function nearestValue(values: Iterable<string | undefined>, order: SortOrder) {
  return furthestValue(values, order === 'ASC' ? 'DESC' : 'ASC');
}

function candidateSortValue(
  candidate: InvocationCandidate,
  field: InvocationSortV2['field'],
) {
  const value = candidate[field];
  return typeof value === 'string' ? value : undefined;
}

export function candidateSortValues(
  candidates: InvocationCandidate[],
  field: InvocationSortV2['field'],
  hydratedSortValues: SortValues,
) {
  const sortValues = new Map<string, string>();
  for (const candidate of candidates) {
    const value =
      candidateSortValue(candidate, field) ??
      hydratedSortValues.get(candidate.id);
    if (value !== undefined) sortValues.set(candidate.id, value);
  }
  return sortValues;
}

export function readUpToSortValue(
  cappedSources: InvocationCandidate[][],
  sort: InvocationSortV2 | undefined,
) {
  if (!sort) return undefined;
  return nearestValue(
    cappedSources.map((candidates) =>
      furthestValue(
        candidates.map((candidate) =>
          candidateSortValue(candidate, sort.field),
        ),
        sort.order,
      ),
    ),
    sort.order,
  );
}

export function sortRowsBySortValue<Row extends { id: string }>(
  rows: Row[],
  sortValues: SortValues,
  order: SortOrder,
) {
  const direction = order === 'ASC' ? 1 : -1;
  return rows.toSorted((left, right) => {
    const leftTime = timeOf(sortValues, left.id);
    const rightTime = timeOf(sortValues, right.id);
    if (leftTime === undefined || rightTime === undefined) {
      return Number(leftTime === undefined) - Number(rightTime === undefined);
    }
    return (leftTime - rightTime) * direction;
  });
}

export function rowsWithinCursor<Row extends { id: string }>(
  rows: Row[],
  sortValues: SortValues,
  order: SortOrder,
  after: InvocationListCursorV2,
) {
  const bound = Date.parse(after.value);
  return rows.filter(({ id }) => {
    const time = timeOf(sortValues, id);
    return (
      time !== undefined && (order === 'ASC' ? time >= bound : time <= bound)
    );
  });
}

export function nextInvocationListCursor({
  rows,
  limit,
  sortValues,
  order,
  after,
  readUpTo,
}: {
  rows: { id: string }[];
  limit: number;
  sortValues: SortValues;
  order: SortOrder;
  after?: InvocationListCursorV2;
  readUpTo?: string;
}): InvocationListCursorV2 | undefined {
  const isCut = rows.length > limit;
  const examinedIds = isCut
    ? rows.slice(0, limit).map(({ id }) => id)
    : [...sortValues.keys()];
  const value = nearestValue(
    [
      isCut
        ? furthestValue(
            examinedIds.map((id) => sortValues.get(id)),
            order,
          )
        : undefined,
      readUpTo,
    ],
    order,
  );
  if (value === undefined) return undefined;
  const time = Date.parse(value);
  const shownBefore =
    after && Date.parse(after.value) === time ? after.ids : [];
  const shownAtValue = examinedIds.filter(
    (id) => timeOf(sortValues, id) === time,
  );
  return { value, ids: [...new Set([...shownBefore, ...shownAtValue])] };
}
