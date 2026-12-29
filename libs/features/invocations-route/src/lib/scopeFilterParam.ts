import { FILTER_QUERY_PREFIX } from '@restate/ui-filter-builder';
import { toFilterParams } from '@restate/util-invocation-links';
import { toScopeFilters } from '@restate/util-scope';

const SCOPE_PARAM = `${FILTER_QUERY_PREFIX}scope`;

export function getScopeFilterAction(params: URLSearchParams, scope?: string) {
  const filter = params.get(SCOPE_PARAM);
  if (!scope || !filter) return 'keep';
  return filter === toFilterParams(toScopeFilters(scope)).get(SCOPE_PARAM)
    ? 'remove'
    : 'leave-scope';
}

export function isScopeFilterParam(key: string) {
  return key === SCOPE_PARAM;
}

export function removeScopeFilter(params: URLSearchParams) {
  params.delete(SCOPE_PARAM);
}
