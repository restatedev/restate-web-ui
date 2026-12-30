import { memo } from 'react';
import {
  getInvocationStatusFromVqueue,
  getInvocationStatusLabel,
  normalizeInvocationStatus,
  type Invocation,
  type InvocationComputedStatus2,
  type InvocationSummaryStage,
} from '@restate/data-access-admin-api-spec';
import { Badge } from '@restate/ui-badge';
import { Chip, ChipSegment } from '@restate/ui-chip';
import { Icon, IconName } from '@restate/ui-icons';
import { Cell } from '@restate/ui-table';
import {
  TableDate,
  TruncateTooltipTrigger,
  TruncateWithTooltip,
} from '@restate/ui-tooltip';
import { useOnboarding } from '@restate/util-feature-flag';
import { tv } from '@restate/util-styles';
import { serviceHref } from '@restate/util-panel';
import { useRestateContext } from '@restate/features-restate-context';
import { LimitKey, VQueueId } from '@restate/features-vqueue-ui';
import {
  ServiceTarget,
  Target,
  type ServiceTargetProps,
} from '@restate/features-service-target';
import { InvocationId } from './InvocationId';
import { InvocationDuration } from './InvocationDuration';
import { InvocationStatusBadge, Status } from './Status';

export const INVOCATION_TABLE_COLUMN_CONFIG = {
  id: { name: 'Invocation', defaultWidth: 170 },
  vqueue_id: { name: 'VQueue ID', defaultWidth: 170 },
  target: { name: 'Target', minWidth: 200 },
  target_handler_name: { name: 'Handler', defaultWidth: 180 },
  limit_key: { name: 'Limit key', defaultWidth: 160 },
  status: { name: 'Status', minWidth: 200 },
  created_at: { name: 'Created at', defaultWidth: 100 },
  modified_at: { name: 'Modified at', defaultWidth: 100 },
  duration: { name: 'Duration', defaultWidth: 110, numeric: true },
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
  modified_at?: string;
  duration?: string;
  scheduled_start_at?: string;
  completed_at?: string;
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
      density="fit"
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
  const status = row.status && normalizeInvocationStatus(row.status);
  return status && getInvocationStatusLabel(status)
    ? (status as InvocationComputedStatus2)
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
    return <Status invocation={invocation} density="fit" />;
  }
  const status = canonicalInvocationStatus(row);
  if (status) {
    return <InvocationStatusBadge status={status} density="fit" />;
  }
  return row.status ? (
    <Badge size="sm">{fallbackStatusLabel(row.status)}</Badge>
  ) : null;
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
    <TruncateWithTooltip
      tooltipContent={handler}
      copyText={handler}
      containerClassName="w-fit"
      overflowVisible
    >
      <Chip
        size="sm"
        containerClassName="align-middle"
        href={service ? serviceHref(baseUrl, { service, handler }) : undefined}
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
  );
}

export function InvocationTableDate({
  value,
  tooltipTitle = INVOCATION_TABLE_COLUMN_CONFIG.created_at.name,
  pastPrefix,
}: {
  value?: string;
  tooltipTitle?: string;
  pastPrefix?: string;
}) {
  return (
    <TableDate
      value={value}
      tooltipTitle={tooltipTitle}
      pastPrefix={pastPrefix}
    />
  );
}

const TableTarget = memo(function TableTarget(props: ServiceTargetProps) {
  const { scope } = useRestateContext();
  return <ServiceTarget {...props} showScope={props.scope !== scope} />;
});

function visibleCellContent(
  column: InvocationTableColumnKey,
  row: InvocationTableRow,
  invocation: Invocation | undefined,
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
      return row.target_service_name && row.target_handler_name ? (
        <TableTarget
          scope={row.scope}
          service={row.target_service_name}
          serviceKey={row.target_service_key}
          handler={row.target_handler_name}
          serviceType={row.target_service_ty}
          density="fit"
          className="w-full"
        />
      ) : row.target ? (
        <Target target={row.target} density="fit" className="w-full" />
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
    case 'modified_at':
      return (
        <TableDate
          value={row[column]}
          tooltipTitle={INVOCATION_TABLE_COLUMN_CONFIG[column].name}
        />
      );
    case 'duration':
      return row.created_at && row.duration ? (
        <InvocationDuration
          invocation={{
            created_at: row.created_at,
            duration: row.duration,
            scheduled_start_at: row.scheduled_start_at,
            completed_at: row.completed_at,
          }}
        />
      ) : null;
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
  return (
    <Cell
      className={invocationTableCellStyles({
        isTarget: column === 'target',
        className,
      })}
    >
      {isVisible ? (
        visibleCellContent(column, row, invocation)
      ) : (
        <div className="min-h-6 w-fit max-w-full truncate rounded-md bg-emphasis/70 text-transparent">
          {value}
        </div>
      )}
    </Cell>
  );
}
