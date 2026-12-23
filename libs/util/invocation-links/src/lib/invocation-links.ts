// eslint-disable-next-line no-restricted-imports
import {
  INBOX_INVOCATION_STATUSES,
  TERMINAL_INVOCATION_STATUSES,
  type FilterItem,
} from '@restate/data-access-admin-api-spec';

const FAILED_SUBSTATES = ['failed', 'cancelled', 'killed'];
const COMPLETED_STATUSES = TERMINAL_INVOCATION_STATUSES;
const INBOX_STATUSES = INBOX_INVOCATION_STATUSES;

function setNotCompletedFilter(
  params: URLSearchParams,
  notCompletedOnly: boolean,
) {
  if (notCompletedOnly) {
    params.set(
      'filter_status',
      JSON.stringify({ operation: 'NOT_IN', value: COMPLETED_STATUSES }),
    );
  }
}

export type InvocationsSort = { field: string; order: 'ASC' | 'DESC' };

function setSort(params: URLSearchParams, sort: InvocationsSort | undefined) {
  if (!sort) return;
  params.set('sort_field', sort.field);
  params.set('sort_order', sort.order);
}

function setFilters(params: URLSearchParams, filters: FilterItem[] = []) {
  for (const [key, value] of toFilterParams(filters)) {
    params.set(key, value);
  }
}

function resolveStatuses(
  statusName: string | readonly string[],
  expandFailed = true,
): string[] {
  if (typeof statusName !== 'string') {
    return [
      ...new Set(
        statusName.flatMap((name) => resolveStatuses(name, expandFailed)),
      ),
    ];
  }
  if (expandFailed && statusName === 'failed') return FAILED_SUBSTATES;
  if (statusName === 'inbox') return INBOX_STATUSES;
  if (statusName === 'finished') return COMPLETED_STATUSES;
  if (statusName === 'ready-yielded-backing-off') {
    return ['ready', 'yielded', 'backing-off'];
  }
  return [statusName];
}

// /invocations owns filter_*, sort_*, column. Any of those arriving via
// existingParams have leaked from elsewhere — strip them. The single
// exception is filter_created_at, which is the documented way for callers
// to add a time-range filter via toCreatedAfterParam.
function buildParams(existingParams?: URLSearchParams) {
  const out = new URLSearchParams();
  if (!existingParams) return out;
  for (const [key, value] of existingParams) {
    if (key === 'filter_created_at') {
      out.append(key, value);
      continue;
    }
    if (
      key.startsWith('filter_') ||
      key.startsWith('sort_') ||
      key === 'column'
    ) {
      continue;
    }
    out.append(key, value);
  }
  return out;
}

export function toFilterParams(filters: FilterItem[]): URLSearchParams {
  const params = new URLSearchParams();
  for (const f of filters) {
    const body =
      'value' in f
        ? { operation: f.operation, value: f.value }
        : { operation: f.operation };
    params.append(`filter_${f.field}`, JSON.stringify(body));
  }
  return params;
}

export function toCompletedInvocationsBucketHref(
  baseUrl: string,
  {
    start,
    end,
    outcome = 'completed',
    outcomes,
    service,
    handler,
    existingParams,
  }: {
    start: string | Date;
    end: string | Date;
    outcome?: 'completed' | 'succeeded' | 'failed' | 'cancelled' | 'killed';
    outcomes?: readonly ('succeeded' | 'failed' | 'cancelled' | 'killed')[];
    service?: string;
    handler?: string;
    existingParams?: URLSearchParams;
  },
) {
  const params = buildParams(existingParams);
  if (service) {
    params.set(
      'filter_target_service_name',
      JSON.stringify({ operation: 'IN', value: [service] }),
    );
  }
  if (service && handler) {
    params.set(
      'filter_target_handler_name',
      JSON.stringify({ operation: 'IN', value: [handler] }),
    );
  }
  const statusValues = outcomes?.length
    ? [...outcomes]
    : outcome === 'succeeded'
      ? ['succeeded']
      : outcome === 'completed'
        ? COMPLETED_STATUSES
        : [outcome];
  params.set(
    'filter_status',
    JSON.stringify({ operation: 'IN', value: statusValues }),
  );
  params.set(
    'filter_completed_at',
    JSON.stringify({
      operation: 'BETWEEN',
      value: {
        start: start instanceof Date ? start.toISOString() : start,
        end: end instanceof Date ? end.toISOString() : end,
      },
    }),
  );
  return `${baseUrl}/invocations?${params.toString()}`;
}

export function toInvocationsHref(
  baseUrl: string,
  statusName: string,
  {
    expandFailed = true,
    existingParams,
  }: { expandFailed?: boolean; existingParams?: URLSearchParams } = {},
) {
  const params = buildParams(existingParams);
  params.set(
    'filter_status',
    JSON.stringify({
      operation: 'IN',
      value: resolveStatuses(statusName, expandFailed),
    }),
  );
  return `${baseUrl}/invocations?${params.toString()}`;
}

// "In-flight / scheduled": every non-completed invocation, INCLUDING scheduled
// ones that haven't started yet (NOT_IN completed). Broader than
// toInFlightInvocationsHref, which excludes scheduled. Use this where scheduled
// work should be surfaced alongside in-flight — e.g. the overview hero gauge.
export function toInFlightPlusScheduledInvocationsHref(
  baseUrl: string,
  { existingParams }: { existingParams?: URLSearchParams } = {},
) {
  const params = buildParams(existingParams);
  params.set(
    'filter_status',
    JSON.stringify({ operation: 'NOT_IN', value: COMPLETED_STATUSES }),
  );
  return `${baseUrl}/invocations?${params.toString()}`;
}

export function toCompletedInvocationsHref(
  baseUrl: string,
  { existingParams }: { existingParams?: URLSearchParams } = {},
) {
  const params = buildParams(existingParams);
  params.set(
    'filter_status',
    JSON.stringify({ operation: 'IN', value: COMPLETED_STATUSES }),
  );
  return `${baseUrl}/invocations?${params.toString()}`;
}

export function toServiceInvocationsHref(
  baseUrl: string,
  serviceName: string,
  {
    existingParams,
    notCompletedOnly = false,
  }: {
    existingParams?: URLSearchParams;
    notCompletedOnly?: boolean;
  } = {},
) {
  const params = buildParams(existingParams);
  params.set(
    'filter_target_service_name',
    JSON.stringify({ operation: 'IN', value: [serviceName] }),
  );
  setNotCompletedFilter(params, notCompletedOnly);
  return `${baseUrl}/invocations?${params.toString()}`;
}

export function toServiceAndHandlerInvocationsHref(
  baseUrl: string,
  serviceName: string,
  handlerName: string,
  {
    existingParams,
    notCompletedOnly = false,
  }: {
    existingParams?: URLSearchParams;
    notCompletedOnly?: boolean;
  } = {},
) {
  const params = buildParams(existingParams);
  params.set(
    'filter_target_service_name',
    JSON.stringify({ operation: 'IN', value: [serviceName] }),
  );
  params.set(
    'filter_target_handler_name',
    JSON.stringify({ operation: 'IN', value: [handlerName] }),
  );
  setNotCompletedFilter(params, notCompletedOnly);
  return `${baseUrl}/invocations?${params.toString()}`;
}

export function toDeploymentInvocationsHref(
  baseUrl: string,
  deploymentId: string,
  {
    existingParams,
    notCompletedOnly = false,
  }: {
    existingParams?: URLSearchParams;
    notCompletedOnly?: boolean;
  } = {},
) {
  const params = buildParams(existingParams);
  params.set(
    'filter_deployment',
    JSON.stringify({ operation: 'IN', value: [deploymentId] }),
  );
  setNotCompletedFilter(params, notCompletedOnly);
  return `${baseUrl}/invocations?${params.toString()}`;
}

export function toDeploymentStatusInvocationsHref(
  baseUrl: string,
  deploymentId: string,
  statusName: string,
  { existingParams }: { existingParams?: URLSearchParams } = {},
) {
  const params = buildParams(existingParams);
  params.set(
    'filter_deployment',
    JSON.stringify({ operation: 'IN', value: [deploymentId] }),
  );
  params.set(
    'filter_status',
    JSON.stringify({
      operation: 'IN',
      value: resolveStatuses(statusName),
    }),
  );
  return `${baseUrl}/invocations?${params.toString()}`;
}

export function toServiceStatusInvocationsHref(
  baseUrl: string,
  serviceName: string,
  statusName: string | readonly string[],
  {
    expandFailed = true,
    existingParams,
    sort,
    filters,
  }: {
    expandFailed?: boolean;
    existingParams?: URLSearchParams;
    sort?: InvocationsSort;
    filters?: FilterItem[];
  } = {},
) {
  const params = buildParams(existingParams);
  params.set(
    'filter_target_service_name',
    JSON.stringify({ operation: 'IN', value: [serviceName] }),
  );
  params.set(
    'filter_status',
    JSON.stringify({
      operation: 'IN',
      value: resolveStatuses(statusName, expandFailed),
    }),
  );
  setFilters(params, filters);
  setSort(params, sort);
  return `${baseUrl}/invocations?${params.toString()}`;
}

export function toServiceAndHandlerStatusInvocationsHref(
  baseUrl: string,
  serviceName: string,
  handlerName: string,
  statusName: string | readonly string[],
  {
    expandFailed = true,
    existingParams,
    sort,
    filters,
  }: {
    expandFailed?: boolean;
    existingParams?: URLSearchParams;
    sort?: InvocationsSort;
    filters?: FilterItem[];
  } = {},
) {
  const params = buildParams(existingParams);
  params.set(
    'filter_target_service_name',
    JSON.stringify({ operation: 'IN', value: [serviceName] }),
  );
  params.set(
    'filter_target_handler_name',
    JSON.stringify({ operation: 'IN', value: [handlerName] }),
  );
  params.set(
    'filter_status',
    JSON.stringify({
      operation: 'IN',
      value: resolveStatuses(statusName, expandFailed),
    }),
  );
  setFilters(params, filters);
  setSort(params, sort);
  return `${baseUrl}/invocations?${params.toString()}`;
}

export function keyInvocationsHref(
  baseUrl: string,
  identity: { service: string; key: string; scope?: string },
) {
  const params = toFilterParams([
    {
      field: 'target_service_name',
      type: 'STRING_LIST',
      operation: 'IN',
      value: [identity.service],
    },
    {
      field: 'target_service_key',
      type: 'STRING',
      operation: 'EQUALS',
      value: identity.key,
    },
  ]);
  params.set(
    'filter_scope',
    JSON.stringify(
      identity.scope === undefined
        ? { operation: 'IS NULL' }
        : { operation: 'EQUALS', value: identity.scope },
    ),
  );
  return baseUrl + '/invocations?' + params;
}
