import {
  Invocation,
  InvocationComputedStatus2,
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
import { RestateError } from '@restate/util-errors';
import { tv } from '@restate/util-styles';
import { formatOrdinals } from '@restate/util-intl';
import { Ellipsis, Spinner } from '@restate/ui-loading';
import { StatusTimeline } from './StatusTimeline';
import { useInvocationTableLook } from './InvocationTableLook';
import { AwaitingOn } from './journal/entries/AwaitingOn';
import { type PropsWithChildren, useState } from 'react';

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
    isCompact: {
      true: 'min-w-0',
      false: '',
    },
  },
});

const statusRowStyles = tv({
  slots: {
    root: 'flex flex-row items-baseline gap-0.5',
    timeline: 'shrink-0',
  },
  variants: {
    isCompact: {
      true: { root: 'max-w-full min-w-0 flex-nowrap gap-1' },
      false: { root: 'flex-wrap' },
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

const STATUS_LABEL: Record<InvocationComputedStatus2, string> = {
  new: 'New',
  scheduled: 'Scheduled',
  ready: 'Ready',
  yielded: 'Yielded',
  running: 'Running',
  suspended: 'Suspended',
  succeeded: 'Succeeded',
  failed: 'Failed',
  cancelled: 'Cancelled',
  killed: 'Killed',
  'backing-off': 'Backing off',
  paused: 'Paused',
};

export function InvocationStatusBadge({
  status,
  className,
  isRetrying = false,
  hasError = false,
  hasPausedError = false,
  hasAwaitingOn = false,
  mini = false,
  children,
}: PropsWithChildren<{
  status: InvocationComputedStatus2;
  className?: string;
  isRetrying?: boolean;
  hasError?: boolean;
  hasPausedError?: boolean;
  hasAwaitingOn?: boolean;
  mini?: boolean | 'md';
}>) {
  const variant = getBadgeVariant(status, isRetrying);
  const isCompact = useInvocationTableLook() === 'compact';
  return (
    <Badge
      intent={variant}
      className={styles({
        className,
        status,
        isRetrying,
        hasError,
        hasPausedError,
        variant,
        mini,
        hasAwaitingOn,
        isCompact,
      })}
    >
      <Ellipsis visible={status === 'running' && !isCompact}>
        {STATUS_LABEL[status]}
      </Ellipsis>
      {children}
    </Badge>
  );
}

export function Status({
  invocation,
  className,
  mini = false,
  timeline = true,
}: {
  invocation: Invocation;
  className?: string;
  mini?: boolean | 'md';
  timeline?: boolean;
}) {
  const { status } = invocation;
  const isPaused = status === 'paused';
  const isRetrying = Boolean(invocation.isRetrying);
  const error = getRestateError(invocation);
  const isCompact = useInvocationTableLook() === 'compact';
  const row = statusRowStyles({ isCompact });
  return (
    <div className={row.root()}>
      <InvocationStatusBadge
        status={status}
        className={className}
        isRetrying={Boolean(invocation.isRetrying)}
        hasError={status === 'failed'}
        hasPausedError={isPaused}
        mini={mini}
        hasAwaitingOn={Boolean(
          (status === 'running' && invocation.last_awaiting_on_future_json) ||
          (status === 'suspended' && invocation.suspended_waiting_future_json),
        )}
      >
        {/* Secondary detail (error chip, awaiting-on, duration) — hidden
            below `md` so the status stays a single compact pill where space
            is tight (e.g. the invocation header). md:contents keeps these as
            inline children of the badge at md+. */}
        <StatusSecondary mini={mini}>
          {(status === 'failed' || isRetrying) &&
            (isRetrying && !invocation.last_failure ? (
              <TransientLastError invocation={invocation} error={error} />
            ) : (
              <LastError
                isRetrying={isRetrying}
                isFailed={status === 'failed'}
                error={error}
                attemptCount={invocation.retry_count}
              />
            ))}
          {isPaused && <PausedLastError invocationId={invocation.id} />}
          {status === 'running' && (
            <AwaitingOn
              future={invocation.last_awaiting_on_future_json}
              invocationId={invocation.id}
              state="running"
              isPending
              className=""
            />
          )}
          {status === 'suspended' && (
            <AwaitingOn
              future={invocation.suspended_waiting_future_json}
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
  );
}

function PausedLastError({ invocationId }: { invocationId: string }) {
  const [isOpen, setIsOpen] = useState(false);
  const {
    data,
    error: queryError,
    isPending,
  } = useGetPausedError(invocationId, {
    enabled: isOpen,
    staleTime: 0,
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
  const isCompact = useInvocationTableLook() === 'compact';

  return (
    <LastError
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
      label={isCompact ? undefined : 'after…'}
      ariaLabel={isCompact ? 'Why it paused' : undefined}
      onOpenChange={setIsOpen}
    />
  );
}

function TransientLastError({
  invocation,
  error: fallbackError,
}: {
  invocation: Invocation;
  error?: RestateError;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const {
    data,
    error: queryError,
    isPending,
  } = useGetTransientError(invocation.id, {
    enabled: isOpen,
    staleTime: 0,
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
    <LastError
      isRetrying
      isFailed={false}
      error={error}
      queryError={queryError}
      isLoading={isOpen && isPending}
      loadingMessage="Loading last failure…"
      emptyMessage="No transient error was recorded."
      attemptCount={invocation.retry_count}
      onOpenChange={setIsOpen}
    />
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

const ERROR_CODE_REGEXP = /^\[(?<restate_code>\d+)\]/;
export function LastError({
  isRetrying,
  isFailed,
  error,
  attemptCount = 0,
  popoverTitle,
  label,
  ariaLabel,
  queryError,
  isLoading = false,
  loadingMessage,
  emptyMessage,
  onOpenChange,
}: {
  isRetrying: boolean;
  isFailed: boolean;
  error?: RestateError;
  attemptCount?: number;
  popoverTitle?: string;
  label?: string;
  ariaLabel?: string;
  queryError?: Error | null;
  isLoading?: boolean;
  loadingMessage?: string;
  emptyMessage?: string;
  onOpenChange?: (isOpen: boolean) => void;
}) {
  const hasStack = error?.message.includes('\n') || !!error?.stack;
  const isLargeError = Boolean(error && error?.message.length > 200);
  const { trigger, errorIcon, errorBanner } = lastErrorStyles({
    isRetrying,
    hasStack,
    isLargeError,
  });
  const errorCode =
    error?.restate_code ??
    error?.message.match(ERROR_CODE_REGEXP)?.groups?.restate_code;
  const canOpen = Boolean(
    error || queryError || isLoading || loadingMessage || emptyMessage,
  );

  return (
    <Popover onOpenChange={onOpenChange}>
      <PopoverTrigger>
        <Button
          variant="secondary"
          className={trigger()}
          disabled={!canOpen}
          aria-label={ariaLabel}
        >
          <Icon
            name={isRetrying ? IconName.TriangleAlert : IconName.CircleX}
            className={errorIcon()}
          />
          {label ? (
            <span className="truncate">{label}</span>
          ) : isFailed ? (
            errorCode
          ) : attemptCount ? (
            <span className="truncate">
              {formatOrdinals(attemptCount)}{' '}
              <span className="opacity2-80 font-normal">attempt</span>
            </span>
          ) : null}
          {canOpen && (
            <Icon name={IconName.ChevronsUpDown} size="xs" tone="muted" />
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent>
        <DropdownSection
          title={
            popoverTitle ?? (isFailed ? 'Completion failure' : 'Last failure')
          }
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
              isTransient={isRetrying}
            />
          ) : (
            <div className={errorBanner({ className: 'p-4 text-xs' })}>
              {emptyMessage ?? 'No error was recorded.'}
            </div>
          )}
        </DropdownSection>
      </PopoverContent>
    </Popover>
  );
}
