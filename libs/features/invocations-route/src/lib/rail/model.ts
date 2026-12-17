import {
  INVOCATION_STATUS_DEFINITIONS,
  normalizeInvocationStatus,
  TERMINAL_INVOCATION_STATUSES,
} from '@restate/data-access-admin-api-spec';
import { STATUS_ORDER } from '@restate/features-status-chart';
import type { StatusFilter } from '../statusFilter';
import { formatNumber } from '@restate/util-intl';

export type PopulationEntry = {
  name: string;
  label?: string;
  hint?: string;
  count: number;
  isUnknown?: boolean;
  statuses: string[];
};

type ListFilter = { operation: 'IN' | 'NOT_IN'; value: string[] };

function parseListFilter(raw: string | null): ListFilter | undefined {
  if (!raw) return undefined;
  try {
    const parsed = JSON.parse(raw) as Partial<ListFilter>;
    if (
      (parsed.operation === 'IN' || parsed.operation === 'NOT_IN') &&
      Array.isArray(parsed.value) &&
      parsed.value.every((value) => typeof value === 'string')
    ) {
      return { operation: parsed.operation, value: parsed.value };
    }
  } catch {
    return undefined;
  }
  return undefined;
}

export function formatCount(count: number) {
  return formatNumber(count, true);
}

export function parseStatusFilter(value: string | null): StatusFilter {
  const parsed = parseListFilter(value);
  if (!parsed?.value.length) return undefined;
  return {
    field: 'status',
    type: 'STRING_LIST',
    operation: parsed.operation,
    value: [...new Set(parsed.value.map(normalizeInvocationStatus))],
  };
}

export function parseStatuses(value: string | null) {
  const parsed = parseStatusFilter(value);
  if (!parsed) return undefined;
  if (parsed.operation === 'IN') return new Set(parsed.value);
  const excluded = new Set(parsed.value);
  return new Set(STATUS_ORDER.filter((status) => !excluded.has(status)));
}

export function parseServiceIds(value: string | null) {
  const parsed = parseListFilter(value);
  if (!parsed || parsed.operation !== 'IN') return undefined;
  return new Set(parsed.value);
}

function withList(
  current: URLSearchParams,
  key: string,
  values: string[] | undefined,
) {
  const params = new URLSearchParams(current);
  if (values && values.length > 0) {
    params.set(key, JSON.stringify({ operation: 'IN', value: values }));
  } else {
    params.delete(key);
  }
  return params;
}

export function withStatuses(
  current: URLSearchParams,
  statuses: string[] | undefined,
) {
  return withList(current, 'filter_status', statuses);
}

export function withoutFiltersHref(baseUrl: string, current: URLSearchParams) {
  const params = new URLSearchParams(current);
  for (const key of Array.from(params.keys())) {
    if (key.startsWith('filter_')) params.delete(key);
  }
  return `${baseUrl}/invocations?${params.toString()}`;
}

export function withServices(
  current: URLSearchParams,
  services: string[] | undefined,
) {
  return withList(current, 'filter_target_service_name', services);
}

export function toggleValues(
  selected: Set<string> | undefined,
  values: string[],
  isOn: boolean,
  known?: Set<string>,
) {
  const next = new Set(
    Array.from(selected ?? []).filter((value) => !known || known.has(value)),
  );
  for (const value of values) {
    if (isOn) {
      next.add(value);
    } else {
      next.delete(value);
    }
  }
  return next.size > 0 ? Array.from(next) : undefined;
}

export function isTerminalStatus(status: string) {
  return (
    status === 'finished' ||
    TERMINAL_INVOCATION_STATUSES.includes(status as never)
  );
}

export function statusesInStages(stages: string[]): ReadonlySet<string> {
  return new Set(
    INVOCATION_STATUS_DEFINITIONS.filter(({ stage }) =>
      stages.includes(stage),
    ).map(({ key }) => key),
  );
}

const OPTIONAL_STATUSES = ['ready', 'yielded'];

export function isOptionalStatus(name: string) {
  return OPTIONAL_STATUSES.includes(name);
}

export function hiddenStatus(
  entry: PopulationEntry,
  revealed: ReadonlySet<string>,
) {
  return (
    entry.count === 0 &&
    isOptionalStatus(entry.name) &&
    !revealed.has(entry.name)
  );
}
