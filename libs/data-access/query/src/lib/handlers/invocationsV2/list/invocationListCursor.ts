import type { InvocationListCursorV2, InvocationSortV2 } from '../shared.js';

type SortValues = ReadonlyMap<string, string>;

function timeOf(sortValues: SortValues, id: string) {
  const value = sortValues.get(id);
  return value === undefined ? undefined : Date.parse(value);
}

export function sortRowsBySortValue<Row extends { id: string }>(
  rows: Row[],
  sortValues: SortValues,
  order: InvocationSortV2['order'],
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
  order: InvocationSortV2['order'],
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
  isCapped,
}: {
  rows: { id: string }[];
  limit: number;
  sortValues: SortValues;
  order: InvocationSortV2['order'];
  after?: InvocationListCursorV2;
  isCapped: boolean;
}): InvocationListCursorV2 | undefined {
  const isCut = rows.length > limit;
  if (!isCut && !isCapped) return undefined;
  const boundaryIds = isCut
    ? rows.slice(0, limit).map(({ id }) => id)
    : [...sortValues.keys()];
  let last: { value: string; time: number } | undefined;
  for (const id of boundaryIds) {
    const value = sortValues.get(id);
    if (value === undefined) continue;
    const time = Date.parse(value);
    if (!last || (order === 'ASC' ? time > last.time : time < last.time)) {
      last = { value, time };
    }
  }
  if (!last) return undefined;
  const { value, time } = last;
  const shownBefore =
    after && Date.parse(after.value) === time ? after.ids : [];
  const shownAtValue = boundaryIds.filter(
    (id) => timeOf(sortValues, id) === time,
  );
  return { value, ids: [...new Set([...shownBefore, ...shownAtValue])] };
}
