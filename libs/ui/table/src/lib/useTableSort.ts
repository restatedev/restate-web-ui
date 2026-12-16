import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router';
import type { SortDescriptor } from 'react-aria-components';

export interface TableSortOptions {
  columns: readonly string[];
  param?: string;
  initial?: SortDescriptor;
}

export function readTableSort(
  raw: string | null,
  { columns, initial }: TableSortOptions,
): SortDescriptor | undefined {
  if (raw === 'none') return undefined;
  if (!raw) return initial;
  const [column, direction, ...extra] = raw.split(':');
  if (
    !column ||
    !columns.includes(column) ||
    extra.length ||
    (direction !== 'ascending' && direction !== 'descending')
  )
    return initial;
  return { column, direction };
}

export function useTableSort(options: TableSortOptions) {
  const [params, setParams] = useSearchParams();
  const { param = 'sort', initial } = options;
  const raw = params.get(param);
  const sort = useMemo(() => readTableSort(raw, options), [raw, options]);
  const setSort = useCallback(
    (value?: SortDescriptor | null) => {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (value)
            next.set(param, String(value.column) + ':' + value.direction);
          else if (initial) next.set(param, 'none');
          else next.delete(param);
          return next;
        },
        { preventScrollReset: true },
      );
    },
    [param, initial, setParams],
  );
  return [sort, setSort] as const;
}
