import { DropdownMenuSelection } from '@restate/ui-dropdown';
import { useEffect, useMemo, useCallback, useState } from 'react';
import type { Key } from 'react-aria';
import { useLocation } from 'react-router';
import { useInvocationSearchParams } from './useInvocationSearchParams';
import { addUserCol, removeUserCol } from './userPreferences';
import { INVOCATION_TABLE_COLUMN_CONFIG } from '@restate/features-invocation-ui';
import { useFeatures } from '@restate/data-access-admin-api';
import { INVOCATION_DEPLOYMENT_TAG_COLUMN_FEATURE } from '@restate/data-access-query';

export const COLUMN_QUERY_PREFIX = 'column';

export const COLUMNS_KEYS = [
  'id',
  'created_at',
  'modified_at',
  'transitioned_at',
  'duration',
  'scheduled_at',
  'scheduled_start_at',
  'running_at',
  // 'next_retry_at',
  'completed_at',
  'target',
  'status',
  'journal_size',
  'invoked_by',
  'deployment',
  'deployment_tag',
  // 'retry_count',
  'idempotency_key',
  'target_service_ty',
  'target_service_name',
  'target_service_key',
  'target_handler_name',
  'pinned_service_protocol_version',
  'completion_retention',
  'journal_retention',
  'actions',
  'restarted_from',
  'scope',
  'limit_key',
  'vqueue_id',
] as const;
export type ColumnKey = (typeof COLUMNS_KEYS)[number];

export const COLUMN_NAMES: Record<ColumnKey, string> = {
  id: INVOCATION_TABLE_COLUMN_CONFIG.id.name,
  created_at: INVOCATION_TABLE_COLUMN_CONFIG.created_at.name,
  modified_at: 'Modified at',
  transitioned_at: 'Last status change',
  duration: 'Duration',
  scheduled_at: 'Scheduled at',
  scheduled_start_at: 'Scheduled to start at',
  running_at: 'Running since',
  // next_retry_at: 'Next retry',
  completed_at: 'Completed at',
  target: INVOCATION_TABLE_COLUMN_CONFIG.target.name,
  status: INVOCATION_TABLE_COLUMN_CONFIG.status.name,
  journal_size: 'Journal',
  invoked_by: 'Invoked by',
  deployment: 'Deployment',
  deployment_tag: 'Deployment tag',
  // retry_count: 'Attempt count',
  idempotency_key: 'Idempotency key',
  target_service_ty: 'Service type',
  target_service_name: 'Service name',
  target_service_key: 'Service key',
  target_handler_name: INVOCATION_TABLE_COLUMN_CONFIG.target_handler_name.name,
  pinned_service_protocol_version: 'Service Protocol Version',
  actions: 'Actions',
  completion_retention: 'Completion retention',
  journal_retention: 'Journal retention',
  restarted_from: 'Restarted from',
  scope: 'Scope',
  limit_key: INVOCATION_TABLE_COLUMN_CONFIG.limit_key.name,
  vqueue_id: INVOCATION_TABLE_COLUMN_CONFIG.vqueue_id.name,
};

const SORT_ORDER: Record<ColumnKey, number> = Object.entries(
  COLUMNS_KEYS,
).reduce(
  (p, [sort, col]) => ({ ...p, [col]: Number(sort) }),
  {} as Record<ColumnKey, number>,
);

function sortColumns(a: Key, b: Key) {
  return SORT_ORDER[a as ColumnKey] - SORT_ORDER[b as ColumnKey];
}

export function setColumns(
  searchParams: URLSearchParams,
  columns: ColumnKey[],
) {
  searchParams.delete(COLUMN_QUERY_PREFIX);
  columns.forEach((col) => {
    searchParams.append(COLUMN_QUERY_PREFIX, col);
  });

  return searchParams;
}

const DEFAULT_COLUMNS: ColumnKey[] = [
  'id',
  'created_at',
  'duration',
  'target',
  'status',
];

export function getDefaultInvocationColumns(): ColumnKey[] {
  return [...DEFAULT_COLUMNS];
}

export function setDefaultColumns(searchParams: URLSearchParams) {
  return setColumns(searchParams, getDefaultInvocationColumns());
}

export function isColumnValid(searchParams: URLSearchParams) {
  const columns = searchParams.getAll(COLUMN_QUERY_PREFIX) as ColumnKey[];
  return (
    columns.length > 0 && columns.every((col) => COLUMNS_KEYS.includes(col))
  );
}

export function getAvailableColumnNames(
  features: ReadonlySet<string>,
): Partial<Record<ColumnKey, string>> {
  if (features.has(INVOCATION_DEPLOYMENT_TAG_COLUMN_FEATURE)) {
    return COLUMN_NAMES;
  }
  return Object.fromEntries(
    Object.entries(COLUMN_NAMES).filter(([key]) => key !== 'deployment_tag'),
  );
}

export function useColumns() {
  const features = useFeatures();
  const [searchParams, setSearchParams] = useInvocationSearchParams();
  const location = useLocation();
  const [selectedColumns, _setSelectedColumns] = useState<ColumnKey[]>(
    () => searchParams.getAll(COLUMN_QUERY_PREFIX) as ColumnKey[],
  );
  useEffect(() => {
    const fromUrl = new URLSearchParams(location.search).getAll(
      COLUMN_QUERY_PREFIX,
    ) as ColumnKey[];
    _setSelectedColumns((prev) =>
      prev.length === fromUrl.length && prev.every((c, i) => c === fromUrl[i])
        ? prev
        : fromUrl,
    );
  }, [location.key, location.search]);
  const sortedColumnsList = useMemo(() => {
    return [...Array.from(selectedColumns).sort(sortColumns), 'actions'].map(
      (id, index) => ({
        name: COLUMN_NAMES[id as ColumnKey],
        id,
        isRowHeader: index === 0,
      }),
    ) as { id: ColumnKey; name: string; isRowHeader: boolean }[];
  }, [selectedColumns]);

  const setSelectedColumns = useCallback(
    (keys: DropdownMenuSelection, updateUrl = true) => {
      if (keys instanceof Set) {
        if (updateUrl) {
          const next = new Set(
            Array.from(keys).map((k) => String(k) as ColumnKey),
          );
          const prev = new Set(selectedColumns);
          next.forEach((col) => {
            if (!prev.has(col)) addUserCol(col);
          });
          prev.forEach((col) => {
            if (!next.has(col)) removeUserCol(col);
          });
        }
        _setSelectedColumns(Array.from(keys) as ColumnKey[]);
        if (updateUrl) {
          setSearchParams((old) => {
            old.delete(COLUMN_QUERY_PREFIX);
            keys.forEach((col) => {
              old.append(COLUMN_QUERY_PREFIX, String(col));
            });
            return old;
          });
        }
      }
    },
    [setSearchParams, selectedColumns],
  );

  return {
    selectedColumns,
    setSelectedColumns,
    sortedColumnsList,
    availableColumnNames: getAvailableColumnNames(features),
  };
}
