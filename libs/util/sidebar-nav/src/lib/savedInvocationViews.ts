import { describeStatusFilter } from './describeStatusFilter';

import type { SavedView } from '@restate/ui-saved-views';
import { toFilterParams } from '@restate/util-invocation-links';
import { toScopeFilters } from '@restate/util-scope';

export type SavedInvocationView = SavedView;

export const SAVED_INVOCATION_VIEWS_KEY = 'invocations-saved-views';
export const SAVED_VIEW_QUERY_PARAM = 'view';
export const SHARED_VIEW_NAME_PARAM = 'view_name';
export const SCAN_QUERY_PARAM = 'scan';

const STATUS_KEY = 'filter_status';

function isSavedKey(key: string) {
  return (
    key.startsWith('filter_') ||
    key.startsWith('sort_') ||
    key === 'column' ||
    key === SCAN_QUERY_PARAM
  );
}

function canonicalSearch(
  params: URLSearchParams,
  skip?: (key: string) => boolean,
) {
  const entries = Array.from(params.entries())
    .filter(([key]) => isSavedKey(key) && !skip?.(key))
    .sort(([a, av], [b, bv]) =>
      a === b ? av.localeCompare(bv) : a.localeCompare(b),
    );
  return new URLSearchParams(entries).toString();
}

export function toSavedViewSearch(params: URLSearchParams) {
  return canonicalSearch(params);
}

export function savedViewHref(path: string, view: SavedInvocationView) {
  const params = new URLSearchParams(view.value);
  params.set(SAVED_VIEW_QUERY_PARAM, view.id);
  return `${path}?${params.toString()}`;
}

export function sharedViewHref(
  path: string,
  params: URLSearchParams,
  name: string,
) {
  const next = new URLSearchParams(canonicalSearch(params));
  next.set(SHARED_VIEW_NAME_PARAM, name);
  return `${path}?${next.toString()}`;
}

export function hasSavedViewFilters(params: URLSearchParams) {
  return Array.from(params.keys()).some((key) => key.startsWith('filter_'));
}

export function findSavedInvocationView(
  views: SavedInvocationView[],
  params: URLSearchParams,
): SavedInvocationView | undefined {
  const id = params.get(SAVED_VIEW_QUERY_PARAM);
  return id ? views.find((view) => view.id === id) : undefined;
}

export function withPinnedScope(
  view: SavedInvocationView,
  params: URLSearchParams,
  scope?: string,
) {
  const next = new URLSearchParams(params);
  for (const [key, value] of toFilterParams(toScopeFilters(scope))) {
    if (new URLSearchParams(view.value).has(key)) next.set(key, value);
  }
  return next;
}

export interface SavedViewState {
  isEdited: boolean;
  narrowStatus?: string;
}

export function getSavedViewState(
  view: SavedInvocationView,
  params: URLSearchParams,
  ignoreKey?: (key: string) => boolean,
): SavedViewState {
  const saved = new URLSearchParams(view.value);
  const pinsStatus = saved.has(STATUS_KEY);
  const pinsColumns = saved.has('column');
  const skip = (key: string) =>
    Boolean(ignoreKey?.(key)) ||
    (!pinsStatus && key === STATUS_KEY) ||
    (!pinsColumns && key === 'column');
  const isEdited =
    canonicalSearch(saved, skip) !== canonicalSearch(params, skip);
  const narrowStatus = pinsStatus
    ? undefined
    : (params.get(STATUS_KEY) ?? undefined);
  return { isEdited, narrowStatus };
}

function parseFilter(raw: string | null) {
  if (!raw) return undefined;
  try {
    return JSON.parse(raw) as { operation?: string; value?: unknown };
  } catch {
    return undefined;
  }
}

function describeNames(raw: string | null, plural: string) {
  const filter = parseFilter(raw);
  if (!filter || !Array.isArray(filter.value) || filter.value.length === 0) {
    return undefined;
  }
  const values = filter.value.map(String);
  const label = values.length === 1 ? values[0] : `${values.length} ${plural}`;
  return filter.operation === 'NOT_IN' ? `Not ${label}` : label;
}

const DESCRIBED_FILTERS = new Set([
  STATUS_KEY,
  'filter_target_service_name',
  'filter_target_handler_name',
]);

export function describeInvocationsQuery(params: URLSearchParams) {
  const parts = [
    describeNames(params.get('filter_target_service_name'), 'services'),
    describeNames(params.get('filter_target_handler_name'), 'handlers'),
    describeStatusFilter(params.get(STATUS_KEY)),
  ].filter((part): part is string => Boolean(part));
  const otherFilters = Array.from(params.keys()).filter(
    (key) => key.startsWith('filter_') && !DESCRIBED_FILTERS.has(key),
  ).length;
  return { parts, otherFilters };
}

export function suggestSavedViewName(params: URLSearchParams) {
  const { parts } = describeInvocationsQuery(params);
  return parts.length > 0 ? parts.slice(0, 2).join(' · ') : 'My view';
}
