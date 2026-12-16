import type { InvocationComputedStatus2 } from '@restate/data-access-admin-api-spec';
import { Button } from '@restate/ui-button';
import { Icon, IconName } from '@restate/ui-icons';
import { tv } from '@restate/util-styles';
import { EntryProps } from './types';
import { Failure } from '../Failure';
import { getFailureClassName, useIsFit } from '../fitRows';
import {
  type AttemptEntry,
  getAttemptOpenKey,
  useJournalAttempts,
} from '../attempts';
import { InvocationStatusBadge, NeutralStatusBadge } from '../../Status';

const OUTCOME_STATUS: Partial<Record<string, InvocationComputedStatus2>> = {
  suspended: 'suspended',
  paused: 'paused',
  killed: 'killed',
  failed: 'failed',
};

const OUTCOME_LABELS: Partial<Record<string, string>> = {
  restarted: 'Restarted',
  lost: 'Lost',
};

const styles = tv({
  slots: {
    base: 'mr-2 flex min-w-0 items-center gap-[1ch] font-sans text-muted',
    toggle: '-ml-1.5 shrink-0',
    heading: 'flex h-6 shrink-0 items-center gap-1 pr-1.5 text-xs',
    spacer: 'size-3 shrink-0',
    label: 'min-w-[12ch] shrink-0 text-left',
    note: 'min-w-0 truncate text-xs',
  },
});

function outcomeLabel(kind: string) {
  return (
    OUTCOME_LABELS[kind] ??
    `${kind.charAt(0).toUpperCase()}${kind.slice(1).replaceAll('_', ' ')}`
  );
}

function getReturnedStatus(
  invocation: EntryProps<AttemptEntry>['invocation'],
): InvocationComputedStatus2 {
  if (invocation?.completion_result !== 'failure') {
    return 'succeeded';
  }
  return invocation.status === 'cancelled' ? 'cancelled' : 'failed';
}

function AttemptOutcome({ entry, invocation }: EntryProps<AttemptEntry>) {
  const isFit = useIsFit();
  const message = entry.error?.message;
  if (message) {
    return (
      <Failure
        message={message}
        restate_code={entry.error?.restateCode}
        stacktrace={entry.error?.stack}
        metadata={entry.error?.metadata}
        isRetrying={entry.error?.isTransient}
        className={getFailureClassName(isFit, message)}
      />
    );
  }
  if (entry.isPending) {
    return <InvocationStatusBadge status="running" size="xs" />;
  }
  if (entry.outcome === 'returned') {
    return (
      <InvocationStatusBadge status={getReturnedStatus(invocation)} size="xs" />
    );
  }
  if (!entry.outcome) {
    return null;
  }
  const status = OUTCOME_STATUS[entry.outcome];
  if (status) {
    return <InvocationStatusBadge status={status} size="xs" />;
  }
  return (
    <NeutralStatusBadge size="xs">
      {outcomeLabel(entry.outcome)}
    </NeutralStatusBadge>
  );
}

export function Attempt({ entry, invocation }: EntryProps<AttemptEntry>) {
  const { openKeys, toggle, soleInvocationIds } = useJournalAttempts();
  const key = getAttemptOpenKey(invocation?.id, entry.attemptKey);
  const s = styles();
  const failedBeforeSteps =
    entry.resultType === 'failure' && (entry.stepCount ?? 0) === 0;
  const note = failedBeforeSteps && (
    <span className={s.note()}>before any step</span>
  );
  if (invocation?.id && soleInvocationIds?.has(invocation.id)) {
    return (
      <div className={s.base()}>
        <AttemptOutcome entry={entry} invocation={invocation} />
        {note}
      </div>
    );
  }
  const canOpen = (entry.stepCount ?? 0) > 0;
  const isOpen = canOpen && openKeys.has(key);
  const count = entry.count ?? 1;
  const label =
    count > 1
      ? `Attempts ${entry.attempt}–${entry.lastAttempt}`
      : `Attempt ${entry.attempt}`;

  return (
    <div className={s.base()}>
      {canOpen ? (
        <Button
          variant="ghost"
          className={s.toggle()}
          onClick={() => toggle?.(key, !isOpen)}
          aria-expanded={isOpen}
        >
          <Icon
            name={isOpen ? IconName.ChevronDown : IconName.ChevronRight}
            size="xs"
          />
          <span className={s.label()}>{label}</span>
        </Button>
      ) : (
        <div className={s.heading()}>
          <span className={s.spacer()} />
          <span className={s.label()}>{label}</span>
        </div>
      )}
      <AttemptOutcome entry={entry} invocation={invocation} />
      {note}
    </div>
  );
}
