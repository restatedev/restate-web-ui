import { DeploymentTagBadge } from '@restate/features-deployment';
import {
  Invocation,
  JournalEntryV2,
  ServiceType,
} from '@restate/data-access-admin-api-spec';
import { Cell } from '@restate/ui-table';
import { TruncateWithTooltip } from '@restate/ui-tooltip';
import { ColumnKey } from './columns';
import { ComponentType, createContext, useContext, useState } from 'react';
import { Badge } from '@restate/ui-badge';
import {
  SERVICE_TYPE_LABELS,
  ServiceTypeExplainer,
} from '@restate/features-explainers';
import { CellProps } from './cells/types';
import { formatNumber, formatPlurals } from '@restate/util-intl';
import { tv } from '@restate/util-styles';
import {
  Actions,
  getSearchParams,
  InvocationDeploymentCell,
  InvocationId,
  JournalV2,
  Retention,
} from '@restate/features-invocation-route';
import { Popover, PopoverContent, PopoverTrigger } from '@restate/ui-popover';
import { Button } from '@restate/ui-button';
import { DropdownSection } from '@restate/ui-dropdown';
import { Icon, IconName } from '@restate/ui-icons';
import { Link } from '@restate/ui-link';
import { useRestateContext } from '@restate/features-restate-context';
import { useLocation } from 'react-router';
import { useGetJournalEntryMetadata } from '@restate/data-access-admin-api-hooks';
import { Ellipsis, Spinner } from '@restate/ui-loading';
import { ErrorBanner } from '@restate/ui-error';
import {
  Duration,
  InvocationDuration,
  ENTRY_COMMANDS_NAMES,
  ENTRY_NOTIFICATIONS_NAMES,
  EntryChain,
  InvocationTableCell,
  InvocationTableDate,
  isInvocationTableColumnKey,
  useInvocationTableLook,
  type InvocationTableColumnKey,
} from '@restate/features-invocation-ui';
import { Target } from '@restate/features-service-target';
import { Scope } from '@restate/features-vqueue-ui';

function withDate({
  tooltipTitle,
  field,
}: {
  tooltipTitle: string;
  field: Extract<
    keyof Invocation,
    | 'created_at'
    | 'modified_at'
    | 'scheduled_at'
    | 'scheduled_start_at'
    | 'running_at'
    | 'completion_expiration'
    | 'journal_expiration'
    | 'next_retry_at'
    | 'completed_at'
  >;
}) {
  return (props: { invocation: Invocation }) => {
    const value = props.invocation[field];
    return (
      <InvocationTableDate
        value={typeof value === 'string' ? value : undefined}
        tooltipTitle={tooltipTitle}
      />
    );
  };
}

function withRetention({
  field,
}: {
  field: Extract<
    keyof Invocation,
    'completion_retention' | 'journal_retention'
  >;
}) {
  return (props: { invocation: Invocation }) => {
    if (field === 'completion_retention') {
      return <Retention invocation={props.invocation} type="completion" />;
    } else {
      return <Retention invocation={props.invocation} type="journal" />;
    }
  };
}

const withFieldStyles = tv({
  base: 'w-full border-none bg-transparent pl-0',
});

function formatFieldValue(value: Invocation[keyof Invocation] | null) {
  if (value == null) {
    return '';
  }
  if (typeof value === 'number') {
    return formatNumber(value);
  }
  if (typeof value === 'string') {
    return value;
  }
  return JSON.stringify(value);
}

function withField({
  field,
  className,
}: {
  field: keyof Invocation;
  className?: string;
}) {
  return (props: { invocation: Invocation }) => {
    const value = formatFieldValue(props.invocation[field]);
    return (
      <Badge className={withFieldStyles({ className })}>
        <TruncateWithTooltip>{value}</TruncateWithTooltip>
      </Badge>
    );
  };
}

const SERVICE_TYPE_NAME: Record<Invocation['target_service_ty'], ServiceType> =
  {
    service: 'Service',
    virtual_object: 'VirtualObject',
    workflow: 'Workflow',
  };

function Type({ invocation }: CellProps) {
  const type = SERVICE_TYPE_NAME[invocation.target_service_ty];
  return (
    <Badge className="max-w-full bg-muted/80">
      <span className="truncate">{SERVICE_TYPE_LABELS[type]}</span>
      <ServiceTypeExplainer
        type={type}
        variant="indicator-button"
        className="ml-1 flex-row-reverse"
      />
    </Badge>
  );
}

export const SubscriptionSourcesContext = createContext<
  ReadonlyMap<string, string>
>(new Map());

function InvokedBy({ invocation }: CellProps) {
  const subscriptionSources = useContext(SubscriptionSourcesContext);
  if (invocation.invoked_by === 'ingress') {
    return <Badge borderless>Ingress</Badge>;
  } else if (invocation.invoked_by === 'restart_as_new') {
    return (
      <div className="flex w-full items-center gap-0.5">
        <Badge borderless>Restarted by</Badge>
        {invocation.restarted_from && (
          <InvocationId
            id={invocation.restarted_from}
            className="w-[20ch] max-w-full min-w-0 pr-1 pl-1.5 text-muted"
          />
        )}
      </div>
    );
  } else if (invocation.invoked_by === 'subscription') {
    return (
      <div className="flex w-full flex-col items-center gap-0.5">
        <div className="flex w-full items-center gap-0.5">
          <Badge borderless>Subscription</Badge>
          <span className="text-normal inline-block flex-auto truncate font-mono text-2xs text-muted">
            {invocation.invoked_by_subscription_id && (
              <TruncateWithTooltip>
                {invocation.invoked_by_subscription_id}
              </TruncateWithTooltip>
            )}
          </span>
        </div>
        <Badge
          size="xs"
          mono
          className="mr-1 ml-1 max-w-full truncate bg-surface"
        >
          <TruncateWithTooltip copyText={invocation.invoked_by_subscription_id}>
            {invocation.invoked_by_subscription_id &&
              subscriptionSources.get(invocation.invoked_by_subscription_id)}
          </TruncateWithTooltip>
        </Badge>
      </div>
    );
  } else if (invocation.invoked_by_target) {
    return (
      <div className="flex w-full flex-col items-start gap-0.5 pr-2">
        <Target
          target={invocation.invoked_by_target}
          density="fit"
          className="w-full"
        />
        {invocation.invoked_by_id && (
          <InvocationId
            id={invocation.invoked_by_id}
            className="w-[20ch] max-w-full min-w-0 pr-1 pl-1.5 text-muted"
            size="sm"
          />
        )}
      </div>
    );
  }
  return null;
}

function withCell(Component: ComponentType<CellProps>, id: ColumnKey) {
  return function InvocationColumnCell({ isVisible, ...props }: CellProps) {
    const isCompact = useInvocationTableLook() === 'compact';
    const key: keyof Invocation | undefined =
      id !== 'actions' && id !== 'transitioned_at'
        ? id !== 'deployment'
          ? id
          : 'pinned_deployment_id'
        : undefined;
    return (
      <Cell align={isCompact ? 'middle' : 'top'}>
        {isVisible ? (
          <Component {...props} />
        ) : (
          <div className="min-h-6 w-fit max-w-full truncate rounded-md bg-emphasis/70 text-transparent">
            {key && props.invocation[key]}
          </div>
        )}
      </Cell>
    );
  };
}

function RestartedFromCell({ invocation }: CellProps) {
  if (!invocation.restarted_from) {
    return null;
  }
  return <InvocationId id={invocation.restarted_from} />;
}

function DeploymentTagCell({ invocation }: CellProps) {
  return invocation.deployment_tag ? (
    <DeploymentTagBadge tag={invocation.deployment_tag} />
  ) : null;
}

function ScopeCell({ invocation }: CellProps) {
  return <Scope value={invocation.scope} variant="table" />;
}

const lastEntryIconStyles = tv({
  base: 'h-3 w-3 shrink-0',
  variants: {
    result: {
      success: 'text-subtle',
      failure: 'text-warning',
    },
  },
  defaultVariants: {
    result: 'success',
  },
});

function getLastJournalEntryName(entry?: JournalEntryV2) {
  return entry?.type
    ? entry.category === 'notification'
      ? { ...ENTRY_NOTIFICATIONS_NAMES }[entry.type]
      : entry.category === 'command'
        ? { ...ENTRY_COMMANDS_NAMES }[entry.type]
        : undefined
    : undefined;
}

function LastJournalEntry({
  entry,
  name,
}: {
  entry: JournalEntryV2;
  name: string;
}) {
  const isCompletion = entry.category === 'notification';

  return (
    <div className="flex max-w-full items-center gap-1 p-3 text-xs text-subtle">
      <Icon name={IconName.CornerDownRight} size="xs" tone="subtle" />
      <span className="truncate font-mono font-medium text-muted italic">
        {name}
        <span className="opacity-70">()</span>
        {entry.category === 'command' && (
          <EntryChain
            entry={entry as Extract<JournalEntryV2, { category?: 'command' }>}
          />
        )}
      </span>
      {isCompletion ? (
        <>
          <span className="shrink-0 opacity-70">→</span>
          <Icon
            name={
              entry.resultType === 'failure' ? IconName.CircleX : IconName.Check
            }
            className={lastEntryIconStyles({
              result: entry.resultType === 'failure' ? 'failure' : 'success',
            })}
          />
        </>
      ) : (
        <Ellipsis className="shrink-0" />
      )}
      {entry.start && (
        <Duration
          prefix={isCompletion ? 'completed' : 'started'}
          suffix="ago"
          date={entry.start}
          tooltipTitle="Last entry appended at"
          className="shrink-0 px-0"
        />
      )}
    </div>
  );
}

function LastJournalEntryPopoverContent({
  invocation,
}: {
  invocation: Invocation;
}) {
  const { data, error, isPending } = useGetJournalEntryMetadata(
    invocation.id,
    (invocation.journal_size || 1) - 1,
  );
  const fnName = getLastJournalEntryName(data);

  return (
    <DropdownSection title="Last journal entry">
      {isPending ? (
        <div className="flex items-center gap-2 p-3 text-sm text-muted">
          <Spinner size="md" />
          Loading last journal entry…
        </div>
      ) : error ? (
        <ErrorBanner error={error} className="m-2 rounded-lg text-xs" />
      ) : data && fnName ? (
        <LastJournalEntry entry={data} name={fnName} />
      ) : (
        <div className="p-3 text-sm text-muted">
          No last journal entry details are available.
        </div>
      )}
    </DropdownSection>
  );
}

function LastJournalEntryPopover({ invocation }: { invocation: Invocation }) {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <Popover onOpenChange={setIsOpen}>
      <PopoverTrigger>
        <Button
          variant="icon"
          className="-ml-1 flex h-auto w-fit max-w-full min-w-0 items-center gap-0 rounded-md border-0 bg-transparent px-1 py-0.5 text-2xs font-normal text-muted shadow-none hover:bg-tint hover:text-secondary pressed:bg-tint-strong [&_.badge]:w-auto [&_.badge]:min-w-0 [&_.badge]:rounded-none [&_.badge]:p-0"
        >
          <span className="sr-only">Show last journal entry. </span>
          <span className="shrink-0">
            <InvocationTableDate
              value={invocation.modified_at}
              tooltipTitle="Modified at"
            />
          </span>
          <span className="min-w-0 truncate text-subtle">
            , journal updated
          </span>
          <Icon
            name={IconName.ChevronsUpDown}
            size="xs"
            tone="subtle"
            className="ml-1"
          />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-80">
        {isOpen && <LastJournalEntryPopoverContent invocation={invocation} />}
      </PopoverContent>
    </Popover>
  );
}

function ModifiedAtCell({ invocation }: CellProps) {
  if (invocation.status === 'running' && invocation.journal_size) {
    return <LastJournalEntryPopover invocation={invocation} />;
  }

  return (
    <InvocationTableDate
      value={invocation.modified_at}
      tooltipTitle="Modified at"
    />
  );
}

function TransitionedAtCell({ invocation }: CellProps) {
  return (
    <InvocationTableDate
      value={invocation.vqueue?.transitioned_at}
      tooltipTitle="Last status change"
    />
  );
}

function JournalCell({ invocation }: CellProps) {
  const { baseUrl } = useRestateContext();
  const location = useLocation();

  if (!invocation.journal_size) {
    if (invocation.completed_at) {
      return (
        <Retention
          invocation={invocation}
          type="journal"
          prefixForCompletion="retention "
        />
      );
    } else {
      return null;
    }
  }

  return (
    <div className="flex w-full flex-wrap items-center gap-x-2 gap-y-0.5">
      <Popover>
        <PopoverTrigger>
          <Button variant="ghost" size="xs">
            {invocation.journal_commands_size || invocation.journal_size}{' '}
            {formatPlurals(invocation.journal_size, {
              one: 'entry',
              other: 'entries',
            })}
            <Icon name={IconName.ChevronsUpDown} size="xs" tone="muted" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="max-w-2xl">
          <DropdownSection
            title={
              <div className="flex items-center">
                <div className="mr-12">
                  Journal{' '}
                  <Retention
                    invocation={invocation}
                    type="journal"
                    prefixForCompletion="retention "
                    prefixForInProgress="retained "
                  />
                </div>
                <Link
                  variant="secondary-button"
                  href={`${baseUrl}/invocations/${invocation.id}${getSearchParams(
                    location.search,
                  )}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="ml-auto flex items-center gap-1 rounded-md px-1.5 py-0.5 font-sans text-xs font-normal"
                >
                  Timeline
                  <Icon name={IconName.ExternalLink} size="xs" />
                </Link>
              </div>
            }
            className="overflow-hidden rounded-2xl bg-subtle"
          >
            <JournalV2
              invocationId={invocation.id}
              className="*:rounded-2xl *:text-xs"
              withTimeline={false}
              withVqueueSnapshot={false}
            />
          </DropdownSection>
        </PopoverContent>
      </Popover>
    </div>
  );
}

function ActionsCell({ invocation }: CellProps) {
  const isCompact = useInvocationTableLook() === 'compact';
  return (
    <Cell align={isCompact ? 'middle' : 'top'} overflow="visible">
      <Actions invocation={invocation} />
    </Cell>
  );
}

const CELLS: Record<
  Exclude<ColumnKey, InvocationTableColumnKey>,
  ComponentType<CellProps>
> = {
  target_service_ty: withCell(Type, 'target_service_ty'),
  invoked_by: withCell(InvokedBy, 'invoked_by'),
  // next_retry_at: withCell(
  //   withDate({ field: 'next_retry_at', tooltipTitle: 'Next retry at' }),
  //   'next_retry_at',
  // ),
  completed_at: withCell(
    withDate({ field: 'completed_at', tooltipTitle: 'Completed at' }),
    'completed_at',
  ),
  modified_at: withCell(ModifiedAtCell, 'modified_at'),
  transitioned_at: withCell(TransitionedAtCell, 'transitioned_at'),
  scheduled_at: withCell(
    withDate({ field: 'scheduled_at', tooltipTitle: 'Scheduled at' }),
    'scheduled_at',
  ),
  scheduled_start_at: withCell(
    withDate({
      field: 'scheduled_start_at',
      tooltipTitle: 'Scheduled to start at',
    }),
    'scheduled_start_at',
  ),
  running_at: withCell(
    withDate({ field: 'running_at', tooltipTitle: 'Running since' }),
    'running_at',
  ),
  idempotency_key: withCell(
    withField({ field: 'idempotency_key', className: 'font-mono' }),
    'idempotency_key',
  ),
  journal_size: withCell(JournalCell, 'journal_size'),
  // retry_count: withCell(withField({ field: 'retry_count' }), 'retry_count'),
  deployment: withCell(InvocationDeploymentCell, 'deployment'),
  deployment_tag: withCell(DeploymentTagCell, 'deployment_tag'),
  target_service_key: withCell(
    withField({ field: 'target_service_key' }),
    'target_service_key',
  ),
  target_service_name: withCell(
    withField({ field: 'target_service_name' }),
    'target_handler_name',
  ),
  pinned_service_protocol_version: withCell(
    withField({ field: 'pinned_service_protocol_version' }),
    'pinned_service_protocol_version',
  ),
  actions: ActionsCell,
  completion_retention: withCell(
    withRetention({
      field: 'completion_retention',
    }),
    'completion_retention',
  ),
  journal_retention: withCell(
    withRetention({
      field: 'journal_retention',
    }),
    'journal_retention',
  ),
  restarted_from: withCell(RestartedFromCell, 'restarted_from'),
  // Tenant view shares this renderer; the main table keeps its existing cell wrapper.
  duration: withCell(InvocationDuration, 'duration'),
  scope: withCell(ScopeCell, 'scope'),
};

export function InvocationCell({
  invocation,
  isVisible,
  column,
}: CellProps & { column: ColumnKey }) {
  if (isInvocationTableColumnKey(column)) {
    return (
      <InvocationTableCell
        column={column}
        row={invocation}
        invocation={invocation}
        isVisible={isVisible}
      />
    );
  }
  const Cell = CELLS[column];
  return <Cell invocation={invocation} isVisible={isVisible} />;
}
