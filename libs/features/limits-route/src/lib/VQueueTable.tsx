import { LimitPanelTable } from './LimitPanelTable';
import { VQUEUE_LIST_QUERY_SIZE } from './limits.constants';
import {
  type useListVqueues,
  useGetVirtualObjectLock,
  useListUserLimits,
  type VQueueMetaRow,
} from '@restate/data-access-admin-api-hooks';
import type { components } from '@restate/data-access-admin-api-spec';
import {
  VirtualObjectInstanceTarget,
  virtualObjectInstanceIdentityFromLockName,
  virtualObjectInstanceHref,
} from '@restate/features-virtual-object-instance';
import {
  DEFAULT_STYLE,
  InvocationsBreakdownTooltipContent,
  StackedStatusBar,
  STATUS_STYLE,
  type StatusBarEntry,
} from '@restate/features-status-chart';
import {
  getServiceTargetEntityLink,
  ServiceTarget,
} from '@restate/features-service-target';
import { InvocationId, VQueueEntryId } from '@restate/features-invocation-ui';
import {
  BlockedStatus,
  blockedLimitCounterIdentity,
  getVqueueGateLabel,
  LimitKey,
  ReadyStatus,
  ScheduledStatus,
  Scope,
  VQueueId,
} from '@restate/features-vqueue-ui';
import { Badge } from '@restate/ui-badge';
import { ChipGroup } from '@restate/ui-chip';
import { useRestateContext } from '@restate/features-restate-context';
import { Cell, type PanelTableColumn } from '@restate/ui-table';
import { TableDate } from '@restate/ui-tooltip';
import { formatCompactISODuration, formatNumber } from '@restate/util-intl';
import { serviceHref } from '@restate/util-panel';
import { tv } from '@restate/util-styles';
import { useMemo, useState, type ReactNode } from 'react';
import type { SortDescriptor } from 'react-aria-components';
import { getBlockedLimitCounterRequest } from './limits.counterFilters';
import {
  limitCountersForIdentityHref,
  limitRulesForPatternHref,
} from './navigation';

type VQueueColumn =
  | 'vqueue'
  | 'serviceLock'
  | 'scope'
  | 'head'
  | 'stages'
  | 'lastActivity';

type Activity = {
  label: string;
  title: string;
  value: string;
  timestamp: number;
};

interface VQueueRow extends VQueueMetaRow {
  latestActivity?: Activity;
}

type ChartTone = 'inbox' | 'running' | 'suspended' | 'paused';

const COLUMNS: PanelTableColumn<VQueueColumn>[] = [
  {
    id: 'vqueue',
    name: 'VQueue',
    isRowHeader: true,
    allowsSorting: true,
    defaultWidth: '2.5fr',
    minWidth: 96,
  },
  {
    id: 'serviceLock',
    name: 'Service / key',
    allowsSorting: true,
    defaultWidth: '2.5fr',
    minWidth: 170,
  },
  {
    id: 'scope',
    name: 'Scope / limit key',
    allowsSorting: true,
    defaultWidth: '2.5fr',
    minWidth: 190,
  },
  {
    id: 'head',
    name: 'Head entry',
    defaultWidth: '3.5fr',
    minWidth: 260,
  },
  {
    id: 'stages',
    name: 'Unfinished entries',
    allowsSorting: true,
    preferredSortDirection: 'descending',
    defaultWidth: '2fr',
    minWidth: 120,
  },
  {
    id: 'lastActivity',
    name: 'Last activity',
    allowsSorting: true,
    preferredSortDirection: 'descending',
    defaultWidth: '2fr',
    minWidth: 150,
  },
];

const COLUMNS_IN_SCOPE = COLUMNS.map((column) =>
  column.id === 'scope'
    ? {
        ...column,
        name: 'Limit key',
        defaultWidth: '1.5fr' as const,
        minWidth: 120,
      }
    : column,
);

const rowStyles = tv({
  base: 'cursor-default [content-visibility:auto]',
});

const headBlockedDetailsStyles = tv({
  slots: {
    root: 'max-w-80',
    details: 'grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-xs',
    term: 'text-subtle',
    value: 'min-w-0 text-right break-all text-secondary tabular-nums',
  },
});

const metricCellStyles = tv({
  slots: {
    root: 'grid w-full min-w-0 grid-cols-[3.5rem_minmax(0,1fr)] items-center gap-2',
    bar: 'w-full max-w-40 min-w-0 justify-self-end',
    value: 'justify-self-start tabular-nums',
  },
});

const metricCell = metricCellStyles();

const STAGES = [
  { label: 'Inbox', key: 'num_inbox', tone: 'inbox' },
  { label: 'Running', key: 'num_running', tone: 'running' },
  { label: 'Suspended', key: 'num_suspended', tone: 'suspended' },
  { label: 'Paused', key: 'num_paused', tone: 'paused' },
] as const satisfies readonly {
  label: string;
  key: keyof VQueueMetaRow;
  tone: ChartTone;
}[];

const ACTIVITIES = [
  {
    label: 'entry enqueued',
    title: 'Last enqueued at',
    key: 'last_enqueued_at',
  },
  { label: 'entry started', title: 'Last started at', key: 'last_start_at' },
  {
    label: 'entry attempted',
    title: 'Last attempted at',
    key: 'last_attempt_at',
  },
  {
    label: 'entry finished',
    title: 'Last finished at',
    key: 'last_finish_at',
  },
] as const satisfies readonly {
  label: string;
  title: string;
  key: keyof VQueueMetaRow;
}[];

function QueueStatus({ row }: { row: VQueueMetaRow }) {
  if (row.queue_is_paused) {
    return (
      <Badge size="sm" intent="warning">
        Paused
      </Badge>
    );
  }
  return null;
}

function latestActivity(row: VQueueMetaRow): Activity | undefined {
  return ACTIVITIES.reduce<Activity | undefined>((latest, activity) => {
    const value = row[activity.key];
    if (typeof value !== 'string') return latest;
    const timestamp = Date.parse(value);
    if (!Number.isFinite(timestamp) || timestamp < (latest?.timestamp ?? 0)) {
      return latest;
    }
    return { label: activity.label, title: activity.title, value, timestamp };
  }, undefined);
}

function lockIdentity(row: VQueueMetaRow) {
  return virtualObjectInstanceIdentityFromLockName(row.lock_name);
}

function chartVisual(tone: ChartTone) {
  return STATUS_STYLE[tone] ?? DEFAULT_STYLE;
}

function StageBars({ row }: { row: VQueueMetaRow }) {
  const statuses = STAGES.map(({ label, key, tone }) => {
    const value = Number(row[key]);
    return {
      name: tone,
      label,
      count: value,
      ...chartVisual(tone),
    } satisfies StatusBarEntry;
  });
  const total = statuses.reduce((sum, status) => sum + status.count, 0);
  if (total === 0) return null;
  const description = statuses
    .map((status) => `${status.label} ${formatNumber(status.count)}`)
    .join(', ');
  return (
    <div className={metricCell.root({ className: 'pr-3' })}>
      <Badge size="sm" className={metricCell.value()}>
        {formatNumber(total, true)}
      </Badge>
      <StackedStatusBar
        total={total}
        statuses={statuses.filter((status) => status.count > 0)}
        tooltipContent={
          <InvocationsBreakdownTooltipContent
            title={
              <div className="text-base! leading-7 font-medium text-inverse-tertiary!">
                Unfinished entries
              </div>
            }
            total={total}
            statuses={statuses}
            noun={{ one: 'entry', other: 'entries' }}
          />
        }
        className={metricCell.bar()}
        aria-label={`Unfinished entries: ${description}, total ${formatNumber(total)}`}
      />
    </div>
  );
}

type SchedulerState = NonNullable<VQueueMetaRow['scheduler']>;
type BlockedResource = NonNullable<SchedulerState['blockedResource']>;
type VirtualObjectLockHolder = components['schemas']['VirtualObjectLockHolder'];
function blockedObjectIdentity(resource: BlockedResource) {
  if (resource.resource !== 'lock') return undefined;
  return virtualObjectInstanceIdentityFromLockName(
    resource.lockName,
    resource.scope,
  );
}

function LockHolderTarget({
  lockHolder,
}: {
  lockHolder: VirtualObjectLockHolder;
}) {
  if (lockHolder.kind === 'invocation') {
    return (
      <InvocationId
        id={lockHolder.id}
        size="md"
        density="fit"
        truncateInMiddle
        popover={false}
        className="max-w-full"
      />
    );
  }
  return (
    <code className="block max-w-full truncate text-2xs text-tertiary">
      {lockHolder.id}
    </code>
  );
}

function HeadBlockedDetails({
  scheduler,
  reason,
}: {
  scheduler: SchedulerState;
  reason: string;
}) {
  const details = [
    { label: 'Reason', value: reason },
    {
      label: 'Blocked for',
      value: scheduler.blockedDuration
        ? formatCompactISODuration(scheduler.blockedDuration)
        : undefined,
    },
    { label: 'Head entry', value: scheduler.headEntryId },
  ].filter(
    (detail): detail is { label: string; value: string } =>
      detail.value !== undefined,
  );
  const styles = headBlockedDetailsStyles();
  return (
    <div className={styles.root()}>
      {details.length > 0 && (
        <dl className={styles.details()}>
          {details.map((detail) => (
            <div key={detail.label} className="contents">
              <dt className={styles.term()}>{detail.label}</dt>
              <dd className={styles.value()}>{detail.value}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}

function StructuredBlockedHeadState({
  scheduler,
  resource,
  baseUrl,
}: {
  scheduler: SchedulerState;
  resource: BlockedResource;
  baseUrl: string;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const objectIdentity = useMemo(
    () => blockedObjectIdentity(resource),
    [resource],
  );
  const counterIdentity = useMemo(
    () => blockedLimitCounterIdentity(resource),
    [resource],
  );
  const counterRequest = useMemo(
    () => getBlockedLimitCounterRequest(resource),
    [resource],
  );
  const lock = useGetVirtualObjectLock(
    objectIdentity?.service ?? '',
    objectIdentity?.key ?? '',
    objectIdentity?.scope,
    {
      enabled: isOpen && Boolean(objectIdentity),
    },
  );
  const counter = useListUserLimits(counterRequest ?? { limit: 1 }, {
    enabled: isOpen && Boolean(counterRequest),
  });
  const limit = counter.data?.limits[0];
  const lockHolder = lock.data?.lockHolder;

  return (
    <BlockedStatus
      resource={resource}
      blockedDuration={scheduler.blockedDuration}
      objectTarget={
        objectIdentity ? (
          <VirtualObjectInstanceTarget
            identity={objectIdentity}
            href={virtualObjectInstanceHref(baseUrl, objectIdentity)}
            containerClassName="w-full"
          />
        ) : undefined
      }
      lockHolderTarget={
        lockHolder ? <LockHolderTarget lockHolder={lockHolder} /> : undefined
      }
      counterHref={
        counterIdentity
          ? limitCountersForIdentityHref(
              baseUrl,
              counterIdentity,
              resource.blockedRule,
            )
          : undefined
      }
      ruleHref={
        resource.blockedRule
          ? limitRulesForPatternHref(baseUrl, resource.blockedRule)
          : undefined
      }
      ruleLimit={limit?.concurrency_limit ?? undefined}
      counterUsage={limit?.usage ?? undefined}
      onOpenChange={setIsOpen}
    />
  );
}

function HeadState({ row, baseUrl }: { row: VQueueMetaRow; baseUrl: string }) {
  const scheduler = row.scheduler;
  if (
    !scheduler ||
    scheduler.status === 'empty' ||
    scheduler.status === 'dormant'
  ) {
    return null;
  }

  if (scheduler.status === 'blocked') {
    if (scheduler.blockedResource) {
      return (
        <StructuredBlockedHeadState
          scheduler={scheduler}
          resource={scheduler.blockedResource}
          baseUrl={baseUrl}
        />
      );
    }
    const blockedResource = scheduler.blockedOn;
    const reason = blockedResource
      ? getVqueueGateLabel(blockedResource)
      : 'resource';
    return (
      <BlockedStatus
        reason={reason}
        details={<HeadBlockedDetails scheduler={scheduler} reason={reason} />}
      />
    );
  }
  if (scheduler.status === 'scheduled') {
    return (
      <ScheduledStatus scheduledAt={scheduler.scheduledAt} density="fit" />
    );
  }
  return <ReadyStatus />;
}

function HeadEntry({ row, baseUrl }: { row: VQueueMetaRow; baseUrl: string }) {
  const scheduler = row.scheduler;
  if (!scheduler) return null;
  return (
    <div className="flex w-full min-w-0 items-center gap-2 pr-1">
      {scheduler.headEntryId && (
        <div className="flex min-w-0 flex-1">
          <VQueueEntryId
            id={scheduler.headEntryId}
            size="md"
            className="max-w-full min-w-0"
          />
        </div>
      )}
      <div className="min-w-[min(10rem,65%)] basis-[55%]">
        <HeadState row={row} baseUrl={baseUrl} />
      </div>
    </div>
  );
}

function RelativeActivity({ activity }: { activity: Activity }) {
  return (
    <span className="flex min-w-0 items-baseline gap-1.5 text-xs">
      <TableDate value={activity.value} tooltipTitle={activity.title} inline />
      <span aria-hidden className="text-faint">
        ·
      </span>
      <span className="min-w-0 truncate font-normal text-subtle">
        {activity.label}
      </span>
    </span>
  );
}

function renderCell(
  row: VQueueRow,
  column: PanelTableColumn<VQueueColumn>,
  baseUrl: string,
  pickedScope?: string,
) {
  switch (column.id) {
    case 'vqueue':
      return (
        <Cell className="min-w-0">
          <span className="flex min-w-0 items-center gap-2 overflow-hidden">
            <VQueueId
              id={row.id}
              popover={false}
              truncateInMiddle
              className="my-0 max-w-full min-w-0 shrink overflow-hidden"
            />
            <QueueStatus row={row} />
          </span>
        </Cell>
      );
    case 'serviceLock': {
      const identity = lockIdentity(row);
      const service = identity?.service ?? row.service_name;
      return (
        <Cell className="min-w-0">
          {service ? (
            <ServiceTarget
              service={service}
              serviceKey={identity?.key}
              serviceType={identity ? 'VirtualObject' : undefined}
              density="fit"
              links={{
                service: { href: serviceHref(baseUrl, { service }) },
                serviceKey: identity
                  ? getServiceTargetEntityLink({
                      baseUrl,
                      service,
                      serviceKey: identity.key,
                      serviceType: 'VirtualObject',
                      scope: row.scope ?? undefined,
                    })
                  : undefined,
              }}
            />
          ) : (
            <span className="text-faint">Unknown</span>
          )}
        </Cell>
      );
    }
    case 'scope': {
      const scope = row.scope === pickedScope ? undefined : row.scope;
      return (
        <Cell className="min-w-0">
          {scope || row.limit_key ? (
            <ChipGroup density="tight" className="w-full min-w-0">
              <Scope
                value={scope ?? undefined}
                variant="table"
                linkFrom="list"
                containerClassName="w-fit shrink-0 data-[scope-relationship]:max-w-1/2"
                relationship={row.limit_key ? 'target' : undefined}
              />
              <LimitKey
                value={row.limit_key ?? undefined}
                variant="table"
                relationship={scope ? 'scope' : undefined}
              />
            </ChipGroup>
          ) : (
            <span className="text-faint">—</span>
          )}
        </Cell>
      );
    }
    case 'head':
      return (
        <Cell className="min-w-0">
          <HeadEntry row={row} baseUrl={baseUrl} />
        </Cell>
      );
    case 'stages':
      return (
        <Cell>
          <StageBars row={row} />
        </Cell>
      );
    case 'lastActivity':
      return (
        <Cell>
          {row.latestActivity && (
            <RelativeActivity activity={row.latestActivity} />
          )}
        </Cell>
      );
  }
}

export function VQueueTable({
  baseUrl,
  vqueues,
  caption,
  emptyPlaceholder,
  dependencies,
  sortDescriptor,
  onSortChange,
}: {
  baseUrl: string;
  vqueues: ReturnType<typeof useListVqueues>;
  caption?: ReactNode;
  emptyPlaceholder?: ReactNode;
  dependencies?: unknown[];
  sortDescriptor?: SortDescriptor;
  onSortChange: (descriptor: SortDescriptor | undefined) => void;
}) {
  const { scope: pickedScope } = useRestateContext();
  const pages = useMemo(
    () =>
      vqueues.pages?.map(
        (page) =>
          page && {
            limit: VQUEUE_LIST_QUERY_SIZE,
            fetchedAt: page.fetchedAt,
            rows: page.vqueues.map((row) => ({
              ...row,
              latestActivity: latestActivity(row),
            })),
          },
      ),
    [vqueues.pages],
  );

  return (
    <LimitPanelTable
      aria-label="VQueues"
      label="VQueues"
      columns={pickedScope ? COLUMNS_IN_SCOPE : COLUMNS}
      pages={pages}
      pagination={vqueues}
      onSortForPagination={
        sortDescriptor?.column === 'vqueue'
          ? undefined
          : () => onSortChange({ column: 'vqueue', direction: 'ascending' })
      }
      columnWidthsStorageKey="vqueues-user-col-widths"
      sortDescriptor={sortDescriptor}
      onSortChange={onSortChange}
      bodyDependencies={[...(dependencies ?? []), vqueues.error]}
      rowHref={(row) => `${baseUrl}/flow-control/vqueues/${row.id}`}
      rowClassName={rowStyles()}
      caption={caption}
      emptyPlaceholder={emptyPlaceholder}
      renderCell={(row, column) =>
        renderCell(row, column, baseUrl, pickedScope)
      }
    />
  );
}
