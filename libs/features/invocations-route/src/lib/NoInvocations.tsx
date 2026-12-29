import type { components } from '@restate/data-access-admin-api-spec';
import { EmptyState } from '@restate/ui-empty-state';
import { Link } from '@restate/ui-link';
import { formatNumber, formatPlurals } from '@restate/util-intl';

type InvocationFilter = components['schemas']['InvocationV2FilterItem'];

const STATUS_TITLES: Record<string, string> = {
  new: 'No new invocations',
  scheduled: 'Nothing is scheduled',
  ready: 'Nothing is ready to run',
  'backing-off': 'Nothing is backing off',
  yielded: 'Nothing has yielded',
  running: 'Nothing is running',
  suspended: 'Nothing is suspended',
  paused: 'Nothing is paused',
  succeeded: 'Nothing succeeded',
  failed: 'Nothing failed',
  cancelled: 'Nothing was cancelled',
  killed: 'Nothing was killed',
};

function getOnlyStatusTitle(filters: InvocationFilter[]) {
  const [filter] = filters;
  return filters.length === 1 &&
    filter?.field === 'status' &&
    filter.type === 'STRING_LIST' &&
    filter.operation === 'IN' &&
    filter.value.length === 1
    ? STATUS_TITLES[filter.value[0] ?? '']
    : undefined;
}

export function NoInvocations({
  filters,
  totalInAnyStatus,
  allInvocationsHref,
}: {
  filters: InvocationFilter[];
  totalInAnyStatus?: number;
  allInvocationsHref: string;
}) {
  if (
    filters.every(({ field }) => field === 'status') &&
    (filters.length === 0 || totalInAnyStatus === 0)
  ) {
    return (
      <EmptyState
        title="No invocations yet"
        description="Invocations will appear here as your services handle requests."
      />
    );
  }

  const statusTitle = getOnlyStatusTitle(filters);
  return (
    <EmptyState
      title={statusTitle ?? 'No invocations match these filters'}
      description={
        statusTitle &&
        totalInAnyStatus &&
        `${formatNumber(totalInAnyStatus, true)} ${formatPlurals(
          totalInAnyStatus,
          {
            one: 'invocation has',
            other: 'invocations have',
          },
        )} a different status.`
      }
    >
      <Link href={allInvocationsHref} variant="secondary-button" size="sm">
        {statusTitle ? 'Show all invocations' : 'Clear filters'}
      </Link>
    </EmptyState>
  );
}
