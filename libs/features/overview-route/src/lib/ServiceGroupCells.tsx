import {
  getEndpoint,
  type Deployment,
} from '@restate/data-access-admin-api-spec';
import {
  buildStatusEntries,
  StackedStatusBar,
} from '@restate/features-status-chart';
import type { ServiceIssue } from '@restate/features-system-health';
import { Badge } from '@restate/ui-badge';
import { Button } from '@restate/ui-button';
import { Icon, IconName } from '@restate/ui-icons';
import { Cell, type PanelTableColumn } from '@restate/ui-table';
import { TableDate } from '@restate/ui-tooltip';
import { formatNumber, formatPlurals } from '@restate/util-intl';
import { tv } from '@restate/util-styles';
import type { ReactElement } from 'react';
import { InvocationCountCell } from './InvocationCountCell';
import {
  getOutcomeEntries,
  type CompletedColumn,
} from './CompletedInvocationsCell';
import {
  COMPLETED_TIMELINE_OUTCOMES,
  type CompletedOutcomeCounts,
} from './completedTimeline';
import { DueNowCell, OldestWaitCell } from './WaitingCells';
import { getOldestDueAt } from './waitingTimes';
import {
  getMetadataGroupKey,
  type ServiceGroup,
  type ServiceGroupBy,
} from './serviceGroups';
import type { OverviewService, ServiceWaiting } from './sortServices';

export interface ServiceGroupTableRow<T extends OverviewService> {
  id: string;
  kind: 'group';
  group: ServiceGroup<T>;
}

export function isServiceGroupRow<T extends OverviewService>(
  row: object,
): row is ServiceGroupTableRow<T> {
  return 'kind' in row && row.kind === 'group';
}

const styles = tv({
  slots: {
    identity: 'flex min-w-0 items-center gap-2',
    count:
      'rounded bg-muted px-1 py-px text-2xs font-medium text-muted tabular-nums',
    issueCount: 'flex items-center gap-1 tabular-nums',
  },
});

const labelStyles = tv({
  base: 'truncate text-sm font-medium text-secondary',
  variants: {
    isMissing: {
      true: 'text-muted',
      false: '',
    },
  },
});

export function getServiceGroupLabel(
  group: ServiceGroup<OverviewService>,
  groupBy: ServiceGroupBy,
  deploymentsMap?: Map<string, Deployment>,
) {
  if (group.value === null) {
    return `No ${getMetadataGroupKey(groupBy) ?? 'value'}`;
  }
  if (groupBy === 'deployment') {
    return getEndpoint(deploymentsMap?.get(group.value)) ?? group.value;
  }
  return group.value;
}

export function renderServiceGroupCell<T extends OverviewService>({
  row,
  column,
  groupBy,
  identityCellClassName,
  chevronClassName,
  deploymentsMap,
  stageCounts,
  serviceIssuesMap,
  waitingByService,
  waitingAsOf,
  isWaitingLoading,
  completed,
  isLoading,
  isError,
}: {
  row: ServiceGroupTableRow<T>;
  column: PanelTableColumn;
  groupBy: ServiceGroupBy;
  identityCellClassName: string;
  chevronClassName: string;
  deploymentsMap?: Map<string, Deployment>;
  stageCounts: Map<string, { name: string; count: number }[]>;
  serviceIssuesMap: Map<string, ServiceIssue[]>;
  waitingByService: Map<string, ServiceWaiting>;
  waitingAsOf?: string;
  isWaitingLoading: boolean;
  completed: CompletedColumn;
  isLoading: boolean;
  isError: boolean;
}): ReactElement {
  const { group } = row;
  const { identity, count, issueCount } = styles();
  const label = getServiceGroupLabel(group, groupBy, deploymentsMap);

  if (column.id === 'name') {
    return (
      <Cell className={identityCellClassName}>
        <div className={identity()}>
          <Button slot="chevron" variant="icon" className={chevronClassName}>
            <Icon name={IconName.ChevronRight} className="h-full w-full" />
          </Button>
          <span className={labelStyles({ isMissing: group.value === null })}>
            {label}
          </span>
          <span className={count()}>{group.services.length}</span>
        </div>
      </Cell>
    );
  }

  if (column.id === 'health') {
    const groupIssues = group.services.flatMap(
      (service) => serviceIssuesMap.get(service.name) ?? [],
    );
    const hasHighSeverity = groupIssues.some(
      (issue) => issue.severity === 'high',
    );
    return (
      <Cell>
        {!isLoading && groupIssues.length > 0 ? (
          <Badge size="sm" intent={hasHighSeverity ? 'danger' : 'warning'}>
            <span className={issueCount()}>
              <Icon name={IconName.TriangleAlert} size="xs" />
              {formatNumber(groupIssues.length)}
            </span>
            <span className="sr-only">
              {formatPlurals(groupIssues.length, {
                one: 'issue',
                other: 'issues',
              })}{' '}
              in {label}
            </span>
          </Badge>
        ) : null}
      </Cell>
    );
  }

  if (column.id === 'invocations') {
    const merged = new Map<string, number>();
    for (const service of group.services) {
      for (const stage of stageCounts.get(service.name) ?? []) {
        merged.set(stage.name, (merged.get(stage.name) ?? 0) + stage.count);
      }
    }
    const entries = buildStatusEntries(
      Array.from(merged, ([status, value]) => ({ status, count: value })),
    ).filter(({ name }) => name !== 'finished');
    const total = entries.reduce((sum, entry) => sum + entry.count, 0);
    return (
      <InvocationCountCell
        label={label}
        noun="not-completed invocations"
        count={total}
        isLoading={isLoading}
        isError={isError}
      >
        <StackedStatusBar
          total={total}
          statuses={entries}
          isLoading={isLoading}
          ariaLabel={`Not-completed invocation status for ${label}`}
          tooltipContent={`${formatNumber(total)} not completed in ${label}`}
        />
      </InvocationCountCell>
    );
  }

  if (column.id === 'completed') {
    const counts: CompletedOutcomeCounts = {
      total: 0,
      outcomes: { succeeded: 0, failed: 0, cancelled: 0, killed: 0 },
    };
    for (const service of group.services) {
      const serviceCounts = completed.byService.get(service.name);
      if (!serviceCounts) continue;
      counts.total += serviceCounts.total;
      for (const outcome of COMPLETED_TIMELINE_OUTCOMES) {
        counts.outcomes[outcome] += serviceCounts.outcomes[outcome];
      }
    }
    return (
      <InvocationCountCell
        label={label}
        noun="completed invocations"
        count={counts.total}
        isLoading={completed.isLoading}
        isError={completed.isError}
      >
        <StackedStatusBar
          total={counts.total}
          statuses={getOutcomeEntries(counts)}
          isLoading={completed.isLoading}
          ariaLabel={`Completed invocation outcomes for ${label}`}
          tooltipContent={`${formatNumber(counts.total)} completed in ${label}`}
        />
      </InvocationCountCell>
    );
  }

  if (column.id === 'due') {
    const due = group.services.reduce(
      (sum, service) => sum + (waitingByService.get(service.name)?.due ?? 0),
      0,
    );
    return <DueNowCell due={due} isLoading={isWaitingLoading} />;
  }

  if (column.id === 'oldest_wait') {
    return (
      <OldestWaitCell
        oldestDueAt={getOldestDueAt(
          group.services.map(
            (service) => waitingByService.get(service.name)?.oldestDueAt,
          ),
        )}
        asOf={waitingAsOf}
        isLoading={isWaitingLoading}
      />
    );
  }

  if (column.id === 'created_at') {
    const latest = group.services
      .map((service) => deploymentsMap?.get(service.deployment_id)?.created_at)
      .filter((date): date is string => Boolean(date))
      .sort()
      .at(-1);
    return (
      <Cell>
        {latest ? (
          <TableDate value={latest} tooltipTitle="Deployed at" live />
        ) : null}
      </Cell>
    );
  }

  return <Cell />;
}
