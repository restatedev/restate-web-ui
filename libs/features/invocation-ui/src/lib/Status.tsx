import {
  getInvocationStatusLabel,
  type Invocation,
  type InvocationComputedStatus2,
} from '@restate/data-access-admin-api-spec';
import {
  useGetPausedError,
  useGetTransientError,
} from '@restate/data-access-admin-api-hooks';
import { Badge } from '@restate/ui-badge';
import { Button } from '@restate/ui-button';
import { DropdownSection } from '@restate/ui-dropdown';
import { ErrorBanner } from '@restate/ui-error';
import { Icon, IconName } from '@restate/ui-icons';
import { Popover, PopoverContent, PopoverTrigger } from '@restate/ui-popover';
import { HoverTooltip } from '@restate/ui-tooltip';
import { RestateError } from '@restate/util-errors';
import { tv } from '@restate/util-styles';
import { formatOrdinals, formatRoundedDuration } from '@restate/util-intl';
import { useSnapshotTime } from '@restate/util-snapshot-time';
import { Ellipsis, Spinner } from '@restate/ui-loading';
import { getLastStatusChange, StatusTimeline } from './StatusTimeline';
import { useInvocationTableLook } from './InvocationTableLook';
import { AwaitingOn, countAwaitedEntries } from './journal/entries/AwaitingOn';
import { StatusFitContext, statusFitStyles, useStatusFit } from './StatusFit';
import { type PropsWithChildren, type ReactNode, useState } from 'react';
import { StatusDetails } from './StatusDetails';
import {
  getInvocationCodeErrorKind,
  getJournalErrorKind,
  LAST_ERROR_KIND_COPY,
  type LastErrorKind,
} from './lastErrorKind';
import { FailureLink } from './FailureLink';
import { LastErrorKindNote } from './LastErrorKindNote';
import { formatRetryLimit, useRetryLimit } from './retryLimit';

export function getRestateError(invocation?: Invocation) {
  if (!invocation) {
    return undefined;
  }
  const message = invocation.last_failure ?? invocation.completion_failure;
  return message
    ? new RestateError(
        message,
        invocation.last_failure_error_code,
        !invocation.completion_failure,
      )
    : undefined;
}

function getBadgeVariant(
  status: InvocationComputedStatus2,
  isRetrying?: boolean,
) {
  if (status === 'backing-off') {
    return 'warning';
  }
  if (isRetrying && status !== 'running') {
    return 'warning';
  }
  switch (status) {
    case 'succeeded':
      return 'success';
    case 'new':
    case 'paused':
      return 'warning';
    case 'running':
      return 'info';
    case 'failed':
      return 'danger';

    default:
      return 'neutral';
  }
}

const styles = tv({
  base: 'relative inline-flex max-w-full gap-2',
  variants: {
    variant: {
      success: '',
      danger: '',
      warning: '',
      neutral: 'bg-muted',
      info: '',
    },
    status: {
      new: 'border-dashed border-pending bg-transparent text-pending-strong',
      scheduled: 'border-dashed border-neutral/60 bg-transparent',
      ready: 'border-dashed border-strong bg-transparent text-muted',
      yielded: 'border-dashed border-strong bg-transparent text-muted',
      running: 'border-dashed',
      suspended: 'border-dashed border-neutral/60 bg-emphasis/40',
      succeeded: '',
      failed: '',
      cancelled: '',
      killed: '',
      'backing-off': 'border border-dashed border-warning',
      paused: 'border-dashed',
    },
    isRetrying: {
      true: 'py-0.5 pr-0.5',
      false: '',
    },
    hasError: {
      true: 'py-0.5 pr-0.5',
      false: '',
    },
    hasPausedError: {
      true: 'py-0.5 pr-0.5',
      false: '',
    },
    hasAwaitingOn: {
      true: 'py-0.5 pr-0.5',
      false: '',
    },
    // The chip variants above tighten the right padding (pr-0.5) to seat the
    // chip. When the chips are hidden (mini="md", below md) that leaves the
    // pill lopsided, so restore symmetric right padding there.
    mini: {
      true: '',
      false: '',
      md: 'max-md:pr-2',
    },
    isFit: {
      true: 'h-6 shrink-0 gap-1 rounded-lg px-2 py-0',
      false: '',
    },
  },
  compoundVariants: [
    {
      isFit: true,
      isRetrying: true,
      className: 'py-px pr-px',
    },
    {
      isFit: true,
      hasError: true,
      className: 'py-px pr-px',
    },
    {
      isFit: true,
      hasPausedError: true,
      className: 'py-px pr-px',
    },
    {
      isFit: true,
      hasAwaitingOn: true,
      className: 'py-px pr-px',
    },
  ],
});

const statusRowStyles = tv({
  slots: {
    root: 'flex flex-row items-baseline gap-0.5',
    timeline: 'flex min-w-0 shrink-[0.01]',
  },
  variants: {
    isCompact: {
      true: { root: 'max-w-full min-w-0 flex-nowrap gap-1' },
      false: { root: 'flex-wrap' },
    },
    isFit: {
      true: {
        root: '@container/status w-full items-center gap-1',
        timeline: 'flex-[0_1_auto]',
      },
      false: {},
    },
  },
});

// Secondary status detail (error chip, awaiting-on, duration). `mini="md"`
// collapses it below `md` only — shown again at md+ — for tight layouts like
// the invocation header; the default keeps it always visible so other Status
// usages are unchanged.
const secondaryStyles = tv({
  base: '',
  variants: {
    mini: { true: 'hidden', md: 'hidden md:contents' },
  },
});

function StatusSecondary({
  mini,
  children,
}: PropsWithChildren<{ mini: boolean | 'md' }>) {
  return mini ? (
    <span className={secondaryStyles({ mini })}>{children}</span>
  ) : (
    children
  );
}

export type StatusDensity = 'default' | 'fit';

const labelTriggerStyles = tv({
  base: 'mx-[-0.1em] min-w-0 truncate rounded-xs px-[0.1em] underline decoration-current/40 decoration-dashed decoration-from-font underline-offset-[0.2em] hover:bg-tint hover:decoration-current/70',
});

export function InvocationStatusBadge({
  status,
  className,
  isRetrying = false,
  hasError = false,
  hasPausedError = false,
  hasAwaitingOn = false,
  mini = false,
  density,
  details,
  size,
  label = getInvocationStatusLabel(status) ?? status,
  children,
}: PropsWithChildren<{
  status: InvocationComputedStatus2;
  className?: string;
  isRetrying?: boolean;
  hasError?: boolean;
  hasPausedError?: boolean;
  hasAwaitingOn?: boolean;
  mini?: boolean | 'md';
  /** `fit` matches the height of fit target chips and keeps one line in a table cell. Defaults to the surrounding `Status` density. */
  density?: StatusDensity;
  /** Shows on hover over the status label. */
  details?: ReactNode;
  size?: 'xs';
  label?: string;
}>) {
  const variant = getBadgeVariant(status, isRetrying);
  const isCompact = useInvocationTableLook() === 'compact';
  const isInFitStatus = useStatusFit();
  const isFit = !size && (density ? density === 'fit' : isInFitStatus);
  return (
    <Badge
      intent={variant}
      size={size ?? (isFit ? 'sm' : undefined)}
      className={styles({
        className,
        status,
        isRetrying,
        hasError,
        hasPausedError,
        variant,
        mini,
        hasAwaitingOn,
        isFit,
      })}
    >
      {details ? (
        <HoverTooltip className={labelTriggerStyles()} content={details}>
          {label}
        </HoverTooltip>
      ) : (
        <Ellipsis visible={status === 'running' && !isCompact && !isFit}>
          {label}
        </Ellipsis>
      )}
      {children}
    </Badge>
  );
}

export function NeutralStatusBadge({
  children,
  density,
  size,
}: PropsWithChildren<{ density?: StatusDensity; size?: 'xs' }>) {
  const isInFitStatus = useStatusFit();
  const isFit = !size && (density ? density === 'fit' : isInFitStatus);
  return (
    <Badge
      intent="neutral"
      size={size ?? (isFit ? 'sm' : undefined)}
      className={styles({ variant: 'neutral', isFit })}
    >
      {children}
    </Badge>
  );
}

export function Status({
  invocation,
  className,
  mini = false,
  timeline = true,
  density = 'default',
}: {
  invocation: Invocation;
  className?: string;
  mini?: boolean | 'md';
  timeline?: boolean;
  /** `fit` keeps the status on one line in a table cell: the detail chip drops its words and the time drops its "for" as the cell narrows, and the time hides when it does not fit whole. */
  density?: StatusDensity;
}) {
  const { status } = invocation;
  const isPaused = status === 'paused';
  const isRetrying = Boolean(invocation.isRetrying);
  const error = getRestateError(invocation);
  const isFit = density === 'fit';
  const isCompact = useInvocationTableLook() === 'compact' || isFit;
  const row = statusRowStyles({ isCompact, isFit });
  const now = useSnapshotTime();
  const hasRetryTime =
    timeline &&
    isRetrying &&
    Boolean(
      status === 'backing-off'
        ? (getLastStatusChange(invocation) ??
            (invocation.next_retry_at &&
              new Date(invocation.next_retry_at).getTime() > now))
        : (invocation.last_start_at ?? invocation.running_at),
    );
  const lastFailureTitle =
    status === 'backing-off' ? getNextRetryText(invocation, now) : undefined;
  const codeErrorKind = getInvocationCodeErrorKind(invocation);
  const retryLimitFor =
    status === 'backing-off' && !isFit ? invocation : undefined;
  return (
    <StatusFitContext.Provider value={isFit}>
      <div className={row.root()}>
        <InvocationStatusBadge
          status={status}
          className={className}
          isRetrying={Boolean(invocation.isRetrying)}
          hasError={status === 'failed'}
          hasPausedError={isPaused}
          mini={mini}
          details={
            isFit ? <StatusDetails invocation={invocation} /> : undefined
          }
          hasAwaitingOn={
            countAwaitedEntries(
              status === 'running'
                ? invocation.last_awaiting_on_future_json
                : status === 'suspended'
                  ? invocation.suspended_waiting_future_json
                  : undefined,
            ) > 0
          }
        >
          {/* Secondary detail (error chip, awaiting-on, duration) — hidden
            below `md` so the status stays a single compact pill where space
            is tight (e.g. the invocation header). md:contents keeps these as
            inline children of the badge at md+. */}
          <StatusSecondary mini={mini}>
            {(status === 'failed' || isRetrying) &&
              (isRetrying && !invocation.last_failure ? (
                <LastError
                  key="transient"
                  invocationId={invocation.id}
                  isRetrying
                  isFailed={false}
                  attemptCount={invocation.retry_count}
                  isNextToTime={hasRetryTime}
                  kind={codeErrorKind}
                  retryLimitFor={retryLimitFor}
                  renderPopover={(isOpen) => (
                    <TransientLastError
                      invocation={invocation}
                      isOpen={isOpen}
                      error={error}
                      popoverTitle={lastFailureTitle}
                      kind={codeErrorKind}
                    />
                  )}
                />
              ) : (
                <LastError
                  invocation={invocation}
                  commandIndex={invocation.last_failure_related_command_index}
                  isRetrying={isRetrying}
                  isFailed={status === 'failed'}
                  error={error}
                  attemptCount={invocation.retry_count}
                  popoverTitle={lastFailureTitle}
                  isNextToTime={hasRetryTime}
                  kind={codeErrorKind}
                  retryLimitFor={retryLimitFor}
                />
              ))}
            {isPaused && (
              <LastError
                invocationId={invocation.id}
                isRetrying
                isFailed={false}
                label={isCompact ? undefined : 'after…'}
                ariaLabel={isCompact ? 'Why it paused' : undefined}
                kind={codeErrorKind}
                renderPopover={(isOpen) => (
                  <PausedLastError
                    invocation={invocation}
                    isOpen={isOpen}
                    kind={codeErrorKind}
                  />
                )}
              />
            )}
            {status === 'running' && (
              <AwaitingOn
                future={invocation.last_awaiting_on_future_json}
                journalSize={invocation.journal_size}
                invocationId={invocation.id}
                state="running"
                isPending
                className=""
              />
            )}
            {status === 'suspended' && (
              <AwaitingOn
                future={invocation.suspended_waiting_future_json}
                journalSize={invocation.journal_size}
                invocationId={invocation.id}
                state="suspended"
                isPending
              />
            )}
          </StatusSecondary>
        </InvocationStatusBadge>
        {timeline && (
          <StatusSecondary mini={mini}>
            {isCompact ? (
              <span className={row.timeline()}>
                <StatusTimeline invocation={invocation} />
              </span>
            ) : (
              <StatusTimeline invocation={invocation} />
            )}
          </StatusSecondary>
        )}
      </div>
    </StatusFitContext.Provider>
  );
}

export function getNextRetryText(invocation: Invocation, now: number) {
  if (!invocation.next_retry_at) return undefined;
  const nextRetryIn = new Date(invocation.next_retry_at).getTime() - now;
  return nextRetryIn > 0
    ? `Next retry in ${formatRoundedDuration(nextRetryIn, { relative: true })}`
    : `Retry was due ${formatRoundedDuration(-nextRetryIn, { relative: true })} ago, still waiting to run`;
}

function PausedLastError({
  invocation,
  isOpen,
  kind,
}: {
  invocation: Invocation;
  isOpen: boolean;
  kind?: LastErrorKind;
}) {
  const {
    data,
    error: queryError,
    isPending,
  } = useGetPausedError(invocation.id, {
    enabled: isOpen,
  });
  const error = data?.message
    ? new RestateError(
        data.message,
        data.relatedRestateErrorCode,
        true,
        data.stack,
      )
    : undefined;
  const isManualPause = Boolean(data) && !error;

  return (
    <LastErrorContent
      invocation={invocation}
      commandIndex={data?.relatedCommandIndex}
      isRetrying
      isFailed={false}
      error={error}
      queryError={queryError}
      isLoading={isOpen && isPending}
      loadingMessage="Loading paused error…"
      emptyMessage={
        isManualPause
          ? 'No failure led to this pause.'
          : 'No paused error was recorded.'
      }
      popoverTitle={isManualPause ? 'Paused manually' : 'Paused after'}
      kind={kind}
      popoverKind={data ? (getJournalErrorKind(data) ?? null) : undefined}
    />
  );
}

function TransientLastError({
  invocation,
  isOpen,
  error: fallbackError,
  popoverTitle,
  kind,
}: {
  invocation: Invocation;
  isOpen: boolean;
  error?: RestateError;
  popoverTitle?: string;
  kind?: LastErrorKind;
}) {
  const {
    data,
    error: queryError,
    isPending,
  } = useGetTransientError(invocation.id, {
    enabled: isOpen,
  });
  const error = data?.message
    ? new RestateError(
        data.message,
        data.relatedRestateErrorCode,
        true,
        data.stack,
      )
    : fallbackError;

  return (
    <LastErrorContent
      invocation={invocation}
      commandIndex={data?.relatedCommandIndex}
      isRetrying
      isFailed={false}
      error={error}
      queryError={queryError}
      isLoading={isOpen && isPending}
      loadingMessage="Loading last failure…"
      emptyMessage="No transient error was recorded."
      popoverTitle={popoverTitle}
      kind={kind}
      popoverKind={data ? (getJournalErrorKind(data) ?? null) : undefined}
    />
  );
}

function RetryLimitDetails({ invocation }: { invocation: Invocation }) {
  const limit = useRetryLimit(invocation);
  return limit && <span>{formatRetryLimit(limit)}</span>;
}

function RetryLimitLabel({
  invocation,
  fallback,
}: {
  invocation: Invocation;
  fallback: ReactNode;
}) {
  const limit = useRetryLimit(invocation);
  if (!limit) {
    return fallback;
  }
  return (
    <span className="truncate">
      {limit.failed}{' '}
      <span className={attemptStyles({ isFit: false, isNextToTime: false })}>
        · {limit.outcome}
      </span>
    </span>
  );
}

const lastErrorStyles = tv({
  base: '',
  slots: {
    trigger:
      'flex h-5 items-center gap-1 truncate rounded-md border-default/80 bg-surface/70 px-1.5 py-0.5 text-2xs shadow-none',
    errorIcon: 'h-3 w-3 shrink-0',
    errorBanner:
      'max-h-full max-w-[min(80rem,90vw)] flex-auto resize overflow-auto rounded-xl',
  },
  variants: {
    isRetrying: {
      true: {
        trigger: 'text-warning-strong',
        errorIcon: 'text-warning',
      },
      false: { trigger: 'text-danger', errorIcon: 'text-danger-subtle' },
    },
    isCodeError: {
      true: { trigger: 'text-danger', errorIcon: 'text-danger' },
      false: {},
    },
    hasStack: {
      true: {
        trigger: '',
        errorIcon: '',
        errorBanner: '',
      },
      false: {
        trigger: '',
        errorIcon: '',
        errorBanner: '',
      },
    },
    isLargeError: {
      true: {
        trigger: '',
        errorIcon: '',
        errorBanner: '',
      },
      false: {
        trigger: '',
        errorIcon: '',
        errorBanner: '',
      },
    },
  },
  compoundVariants: [
    {
      isLargeError: false,
      hasStack: false,
      isRetrying: false,
      className: {
        errorBanner: 'w-xl',
      },
    },
    {
      isLargeError: false,
      hasStack: false,
      isRetrying: true,
      className: {
        errorBanner: 'w-xl',
      },
    },
  ],
});

const attemptStyles = tv({
  base: 'opacity2-80 font-normal',
  variants: {
    isFit: { true: '@max-[15rem]/status:hidden', false: '' },
    isNextToTime: { true: '', false: '' },
  },
  compoundVariants: [{ isFit: true, isNextToTime: true, class: 'hidden' }],
});

const chevronStyles = tv({
  base: '',
  variants: {
    isFit: { true: '@max-[12rem]/status:hidden', false: '' },
    isNextToTime: { true: '', false: '' },
  },
  compoundVariants: [{ isFit: true, isNextToTime: true, class: 'hidden' }],
});

const ERROR_CODE_REGEXP = /^\[(?<restate_code>\d+)\]/;
interface LastErrorContentProps {
  invocation?: Invocation;
  commandIndex?: number;
  isRetrying: boolean;
  isFailed: boolean;
  error?: RestateError;
  popoverTitle?: string;
  queryError?: Error | null;
  isLoading?: boolean;
  loadingMessage?: string;
  emptyMessage?: string;
  kind?: LastErrorKind;
  popoverKind?: LastErrorKind | null;
}

interface LastErrorProps extends LastErrorContentProps {
  attemptCount?: number;
  label?: string;
  ariaLabel?: string;
  onOpenChange?: (isOpen: boolean) => void;
  isNextToTime?: boolean;
  retryLimitFor?: Invocation;
  invocationId?: string;
  renderPopover?: (isOpen: boolean) => ReactNode;
}

export function LastError({
  isRetrying,
  isFailed,
  error,
  attemptCount = 0,
  label,
  ariaLabel,
  onOpenChange,
  isNextToTime = false,
  kind,
  retryLimitFor,
  invocationId,
  renderPopover,
  ...content
}: LastErrorProps) {
  const [popover, setPopover] = useState<{ id?: string; open: boolean }>();
  if (popover && popover.id !== invocationId) setPopover(undefined);
  const isOpen = popover?.id === invocationId ? popover?.open : undefined;
  const kindCopy = kind ? LAST_ERROR_KIND_COPY[kind] : undefined;
  const kindLabel = kindCopy?.label;
  const { trigger, errorIcon } = lastErrorStyles({
    isRetrying,
    isCodeError: Boolean(kind),
  });
  const fit = statusFitStyles();
  const isFit = useStatusFit();
  const errorCode =
    error?.restate_code ??
    error?.message.match(ERROR_CODE_REGEXP)?.groups?.restate_code;
  const canOpen = Boolean(
    renderPopover ||
    error ||
    content.queryError ||
    content.isLoading ||
    content.loadingMessage ||
    content.emptyMessage,
  );
  const attemptLabel = attemptCount ? (
    <span className={isFit ? fit.detailValue() : 'truncate'}>
      {formatOrdinals(attemptCount)}{' '}
      <span className={attemptStyles({ isFit, isNextToTime })}>attempt</span>
    </span>
  ) : null;

  return (
    <Popover
      isOpen={renderPopover ? !!isOpen : undefined}
      onOpenChange={(open) => {
        if (renderPopover) setPopover({ id: invocationId, open });
        onOpenChange?.(open);
      }}
    >
      <PopoverTrigger>
        <Button
          variant="secondary"
          className={trigger({ className: isFit ? fit.detail() : undefined })}
          disabled={!canOpen}
          aria-label={
            kindLabel ??
            ariaLabel ??
            (isFit
              ? isFailed
                ? ['Completion failure', errorCode].filter(Boolean).join(' ')
                : attemptCount
                  ? `Last failure, ${formatOrdinals(attemptCount)} attempt`
                  : 'Last failure'
              : undefined)
          }
        >
          <Icon
            name={isRetrying ? IconName.TriangleAlert : IconName.CircleX}
            className={errorIcon()}
          />
          {kindCopy ? (
            <span className={isFit ? fit.detailValue() : 'truncate'}>
              {kindCopy.shortLabel}
            </span>
          ) : label ? (
            <span className="truncate">{label}</span>
          ) : isFailed ? (
            isFit ? (
              <span className={fit.detailValue()}>{errorCode}</span>
            ) : (
              errorCode
            )
          ) : retryLimitFor ? (
            <RetryLimitLabel
              invocation={retryLimitFor}
              fallback={attemptLabel}
            />
          ) : (
            attemptLabel
          )}
          {canOpen && (
            <Icon
              name={IconName.ChevronsUpDown}
              size="xs"
              tone="muted"
              className={chevronStyles({ isFit, isNextToTime })}
            />
          )}
        </Button>
      </PopoverTrigger>
      {renderPopover ? (
        isOpen !== undefined && renderPopover(isOpen)
      ) : (
        <LastErrorContent
          {...content}
          isRetrying={isRetrying}
          isFailed={isFailed}
          error={error}
          kind={kind}
        />
      )}
    </Popover>
  );
}

function LastErrorContent({
  invocation,
  commandIndex,
  isRetrying,
  isFailed,
  error,
  popoverTitle,
  queryError,
  isLoading,
  loadingMessage,
  emptyMessage,
  kind,
  popoverKind,
}: LastErrorContentProps) {
  const titleKind =
    isLoading || queryError
      ? undefined
      : popoverKind === undefined
        ? kind
        : popoverKind;
  const titleKindLabel = titleKind
    ? LAST_ERROR_KIND_COPY[titleKind].label
    : undefined;
  const { errorBanner } = lastErrorStyles({
    isRetrying,
    hasStack: error?.message.includes('\n') || !!error?.stack,
    isLargeError: Boolean(error && error.message.length > 200),
  });
  return (
    <PopoverContent>
      <DropdownSection
        title={[
          titleKindLabel,
          popoverTitle ?? (isFailed ? 'Completion failure' : 'Last failure'),
        ]
          .filter(Boolean)
          .join(' · ')}
        className=""
      >
        {isLoading ? (
          <div
            role="status"
            className={errorBanner({
              className:
                'flex min-h-20 items-center justify-center gap-2 p-4 text-xs text-muted',
            })}
          >
            <Spinner size="md" />
            {loadingMessage ?? 'Loading error…'}
          </div>
        ) : queryError ? (
          <ErrorBanner error={queryError} className={errorBanner()} />
        ) : error ? (
          <ErrorBanner
            error={error}
            className={errorBanner()}
            isTransient={isRetrying && !titleKind}
          >
            {titleKind && <LastErrorKindNote kind={titleKind} />}
          </ErrorBanner>
        ) : (
          <div className={errorBanner({ className: 'p-4 text-xs' })}>
            {emptyMessage ?? 'No error was recorded.'}
          </div>
        )}
        {invocation && !isLoading && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs empty:hidden">
            {invocation.status === 'backing-off' && (
              <RetryLimitDetails invocation={invocation} />
            )}
            <FailureLink
              invocationId={invocation.id}
              commandIndex={queryError ? undefined : commandIndex}
            />
          </div>
        )}
      </DropdownSection>
    </PopoverContent>
  );
}
