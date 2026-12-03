import {
  getInvocationStatusFromVqueue,
  getInvocationStatusLabel,
  type Invocation,
  type InvocationComputedStatus2,
  type InvocationSummaryStage,
} from '@restate/data-access-admin-api-spec';
import { Badge } from '@restate/ui-badge';
import { Chip, ChipSegment } from '@restate/ui-chip';
import { Icon, IconName } from '@restate/ui-icons';
import { Cell } from '@restate/ui-table';
import {
  DateTooltip,
  TruncateTooltipTrigger,
  TruncateWithTooltip,
} from '@restate/ui-tooltip';
import { formatDurations, formatRoundedDuration } from '@restate/util-intl';
import { useOnboarding } from '@restate/util-feature-flag';
import {
  useDurationSinceLastSnapshot,
  useSnapshotTime,
} from '@restate/util-snapshot-time';
import { tv } from '@restate/util-styles';
import { serviceHref } from '@restate/util-panel';
import { useRestateContext } from '@restate/features-restate-context';
import { LimitKey, VQueueId } from '@restate/features-vqueue-ui';
import { ServiceTarget, Target } from '@restate/features-service-target';
import { InvocationId } from './InvocationId';
import { InvocationStatusBadge, Status } from './Status';
import { useInvocationTableLook } from './InvocationTableLook';

export const INVOCATION_TABLE_COLUMN_CONFIG = {
  id: { name: 'Id', defaultWidth: 170 },
  vqueue_id: { name: 'VQueue ID', defaultWidth: 170 },
  target: { name: 'Target', minWidth: 200 },
  target_handler_name: { name: 'Handler', defaultWidth: 180 },
  limit_key: { name: 'Limit key', defaultWidth: 160 },
  status: { name: 'Status', minWidth: 200 },
  created_at: { name: 'Created at', defaultWidth: 100 },
} as const;

export type InvocationTableColumnKey =
  keyof typeof INVOCATION_TABLE_COLUMN_CONFIG;

export interface InvocationTableRow {
  id: string;
  vqueue_id?: string;
  target?: string;
  target_service_name?: string;
  target_service_key?: string;
  target_handler_name?: string;
  target_service_ty?: Invocation['target_service_ty'];
  scope?: string;
  limit_key?: string;
  stage?: string;
  status?: string;
  created_at?: string;
}

const invocationTableColumnKeys = new Set<string>(
  Object.keys(INVOCATION_TABLE_COLUMN_CONFIG),
);

export function isInvocationTableColumnKey(
  value: string,
): value is InvocationTableColumnKey {
  return invocationTableColumnKeys.has(value);
}

const invocationIdStyles = tv({
  base: 'mr-1 w-fit max-w-full min-w-0 rounded-md [--pulse-size:2px]',
  variants: {
    isOnboarding: { true: 'animate-pulseButton', false: '' },
  },
});

const invocationTableCellStyles = tv({
  base: '',
  variants: {
    isTarget: {
      true: 'pr-2',
      false: '',
    },
    isCompact: {
      true: '',
      false: 'align-top',
    },
  },
});

function InvocationTableId({
  id,
  size = 'default',
}: {
  id: string;
  size?: 'sm' | 'md' | 'default';
}) {
  const isOnboarding = useOnboarding();
  return (
    <InvocationId
      id={id}
      className={invocationIdStyles({ isOnboarding })}
      isLive={isOnboarding}
      size={size}
      truncateInMiddle
      popover={false}
    />
  );
}

function fallbackStatusLabel(status: string) {
  const label = status.replaceAll('-', ' ');
  return `${label.charAt(0).toUpperCase()}${label.slice(1)}`;
}

function canonicalInvocationStatus(
  row: InvocationTableRow,
): InvocationComputedStatus2 | undefined {
  const vqueueStatus = getInvocationStatusFromVqueue({
    stage: row.stage as InvocationSummaryStage | undefined,
    status: row.status,
  });
  if (vqueueStatus) return vqueueStatus;
  return row.status && getInvocationStatusLabel(row.status)
    ? (row.status as InvocationComputedStatus2)
    : undefined;
}

function InvocationTableStatus({
  row,
  invocation,
}: {
  row: InvocationTableRow;
  invocation?: Invocation;
}) {
  if (invocation) {
    return <Status invocation={invocation} />;
  }
  if (!row.status) {
    return null;
  }
  const status = canonicalInvocationStatus(row);
  if (status) {
    return <InvocationStatusBadge status={status} />;
  }
  return <Badge>{fallbackStatusLabel(row.status)}</Badge>;
}

export function InvocationHandler({
  service,
  handler,
}: {
  service?: string;
  handler?: string;
}) {
  const { baseUrl } = useRestateContext();
  if (!handler) return null;

  return (
    <span className="inline-flex max-w-full rounded-lg shadow-xs">
      <TruncateWithTooltip tooltipContent={handler} copyText={handler}>
        <Chip
          href={
            service ? serviceHref(baseUrl, { service, handler }) : undefined
          }
          aria-label={service ? `Open ${service}/${handler}` : undefined}
          className="max-w-full bg-raised text-tertiary italic shadow-none"
        >
          <ChipSegment className="max-w-[18rem] px-1.5">
            <Icon
              name={IconName.Function}
              size="md"
              tone="subtle"
              className="-mr-0.5"
            />
            <TruncateTooltipTrigger>{handler}</TruncateTooltipTrigger>
            {service && (
              <Icon name={IconName.ChevronRight} size="sm" tone="subtle" />
            )}
          </ChipSegment>
        </Chip>
      </TruncateWithTooltip>
    </span>
  );
}

const compactTargetStyles = tv({
  base: '@container/target flex w-full min-w-0 items-center py-0.5 [&_[data-target-icon]]:size-3 @max-[16rem]/target:[&_[data-target-icon]]:hidden [&_[data-target-link-chevron]]:hidden',
});

const COMPACT_TARGET_SEGMENTS = {
  scope: 'min-w-12 flex-[0_4_auto]',
  service: 'min-w-12 flex-[0_1_auto]',
  serviceKey: 'min-w-12 flex-[0_3_auto]',
  handler:
    'min-w-12 flex-[0_1_auto] @max-[16rem]/target:[&_[data-chip-segment-inner]]:pl-2 @max-[16rem]/target:[&_[data-target-handler-icon]]:hidden',
};

export function InvocationTableDate({
  value,
  tooltipTitle = 'Created at',
  pastPrefix,
}: {
  value?: string;
  tooltipTitle?: string;
  pastPrefix?: string;
}) {
  const durationSinceLastSnapshot = useDurationSinceLastSnapshot();
  const lastSnapshot = useSnapshotTime();
  const look = useInvocationTableLook();
  if (!value) {
    return null;
  }
  const { isPast, ...parts } = durationSinceLastSnapshot(value);
  const duration =
    look === 'compact'
      ? formatRoundedDuration(new Date(value).getTime() - lastSnapshot, {
          relative: true,
        })
      : formatDurations(parts);
  const prefix = isPast ? pastPrefix : 'in ';

  return (
    <Badge borderless className="w-full bg-transparent pl-0">
      <span className="w-full truncate">
        {prefix && <span className="font-normal text-muted">{prefix}</span>}
        <DateTooltip date={new Date(value)} title={tooltipTitle}>
          {duration}
        </DateTooltip>
        {isPast && (
          <span className="text-2xs font-normal text-subtle"> ago</span>
        )}
      </span>
    </Badge>
  );
}

function visibleCellContent(
  column: InvocationTableColumnKey,
  row: InvocationTableRow,
  invocation: Invocation | undefined,
  isCompact: boolean,
) {
  switch (column) {
    case 'id':
      return <InvocationTableId id={row.id} />;
    case 'vqueue_id':
      return row.vqueue_id ? (
        <VQueueId
          id={row.vqueue_id}
          popover={false}
          truncateInMiddle
          className="mr-1 w-fit max-w-full min-w-0 rounded-md"
        />
      ) : null;
    case 'target':
      return row.target_service_name && row.target_handler_name && isCompact ? (
        <span className={compactTargetStyles()}>
          <ServiceTarget
            scope={row.scope}
            service={row.target_service_name}
            serviceKey={row.target_service_key}
            handler={row.target_handler_name}
            serviceType={row.target_service_ty}
            density="tight"
            flat
            segmentClassNames={COMPACT_TARGET_SEGMENTS}
          />
        </span>
      ) : row.target_service_name && row.target_handler_name ? (
        <ServiceTarget
          scope={row.scope}
          service={row.target_service_name}
          serviceKey={row.target_service_key}
          handler={row.target_handler_name}
          serviceType={row.target_service_ty}
          className="w-full"
        />
      ) : row.target ? (
        <Target target={row.target} className="w-full" />
      ) : null;
    case 'target_handler_name':
      return (
        <InvocationHandler
          service={row.target_service_name}
          handler={row.target_handler_name}
        />
      );
    case 'limit_key':
      return <LimitKey value={row.limit_key} variant="table" />;
    case 'status':
      return <InvocationTableStatus row={row} invocation={invocation} />;
    case 'created_at':
      return <InvocationTableDate value={row.created_at} />;
  }
}

export function InvocationTableCell({
  column,
  row,
  invocation,
  isVisible = true,
  className,
}: {
  column: InvocationTableColumnKey;
  row: InvocationTableRow;
  invocation?: Invocation;
  isVisible?: boolean;
  className?: string;
}) {
  const value = row[column];
  const isCompact = useInvocationTableLook() === 'compact';
  return (
    <Cell
      className={invocationTableCellStyles({
        isTarget: column === 'target',
        isCompact,
        className,
      })}
    >
      {isVisible ? (
        visibleCellContent(column, row, invocation, isCompact)
      ) : (
        <div className="min-h-6 w-fit max-w-full truncate rounded-md bg-emphasis/70 text-transparent">
          {value}
        </div>
      )}
    </Cell>
  );
}
