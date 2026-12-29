import type {
  Invocation,
  InvocationStatus,
  JournalEntryV2,
} from '@restate/data-access-admin-api-spec';
import { DOMAttributes, ReactElement, ReactNode } from 'react';
import { useJournalTimelineContext } from './JournalContext';
import { HoverTooltip, TimeDetails } from '@restate/ui-tooltip';
import {
  CommandEntryType,
  EventEntryType,
  NotificationEntryType,
} from './entries/types';
import { tv } from '@restate/util-styles';
import { Icon, IconName } from '@restate/ui-icons';
import { isEntryCompletionAmbiguous } from './entries/isEntryCompletionAmbiguous';
import { useGetInvocationJournalWithInvocationV2 } from '@restate/data-access-admin-api-hooks';
import { ErrorBanner } from '@restate/ui-error';
import { RestateError } from '@restate/util-errors';

const entryTooltipStyles = tv({
  base: 'flex h-full',
});

export const TARGET_INVOCATION_NOTES: Partial<
  Record<InvocationStatus, string>
> = {
  suspended: 'Waiting on a suspended invocation',
  paused: 'Waiting on a paused invocation',
  'backing-off': 'Waiting on an invocation that is backing off after a failure',
  new: 'Waiting on an invocation that is queued',
  ready: 'Waiting on an invocation that is queued',
  yielded: 'Waiting on an invocation that is queued',
  scheduled: 'Waiting on a scheduled invocation',
};

export function EntryTooltip({
  className,
  children,
  entry,
  invocation,
  isCopiedFromRestart,
  targetInvocationStatus,
  note,
  now,
  startLabel,
}: {
  entry?: JournalEntryV2;
  invocation?: Invocation;
  className?: string;
  children: ReactElement<DOMAttributes<HTMLElement>, string>;
  isCopiedFromRestart?: boolean;
  targetInvocationStatus?: InvocationStatus;
  note?: ReactNode;
  now?: number;
  startLabel?: string;
}) {
  if (!entry) {
    return children;
  }

  return (
    <HoverTooltip
      content={
        <EntryContent
          entry={entry}
          invocation={invocation}
          isCopiedFromRestart={isCopiedFromRestart}
          targetInvocationStatus={targetInvocationStatus}
          note={note}
          now={now}
          startLabel={startLabel}
        />
      }
      className={entryTooltipStyles({ className })}
      size={entry.type === 'Event: TransientError' ? 'lg' : 'sm'}
      followCursor
      suppressOnScroll
    >
      {children}
    </HoverTooltip>
  );
}

function EntryContent({
  entry,
  invocation,
  isCopiedFromRestart,
  targetInvocationStatus,
  note,
  now,
  startLabel,
}: {
  entry: JournalEntryV2;
  invocation?: ReturnType<
    typeof useGetInvocationJournalWithInvocationV2
  >['data'];
  isCopiedFromRestart?: boolean;
  targetInvocationStatus?: InvocationStatus;
  note?: ReactNode;
  now?: number;
  startLabel?: string;
}) {
  const isScheduled = entry.type === 'Scheduled' && Boolean(entry.end);
  const { isAmbiguous: entryCompletionIsAmbiguous, mode } =
    isEntryCompletionAmbiguous(entry, invocation);
  const { dataUpdatedAt } = useJournalTimelineContext();
  const categoryTitles: Record<string, string> =
    entry.category === 'command'
      ? ENTRY_COMMANDS_TITLES
      : entry.category === 'notification'
        ? ENTRY_NOTIFICATIONS_TITLES
        : entry.category === 'event'
          ? ENTRY_EVENTS_TITLES
          : {};
  const title = categoryTitles[String(entry.type)];
  const targetInvocationNote = targetInvocationStatus
    ? TARGET_INVOCATION_NOTES[targetInvocationStatus]
    : undefined;
  return (
    <div className="flex max-w-6xl flex-col gap-1.5">
      <TimeDetails
        title={
          <>
            {title}
            {isCopiedFromRestart && (
              <span className="font-normal text-inverse-secondary">
                {` (Retained from ${invocation?.restarted_from?.substring(0, 8)}…${invocation?.restarted_from?.slice(-5)})`}
              </span>
            )}
          </>
        }
        start={new Date(String(isScheduled ? entry.end : entry.start))}
        end={
          entry.end && !isScheduled && !entryCompletionIsAmbiguous
            ? new Date(entry.end)
            : undefined
        }
        now={
          entry.isPending && !isScheduled
            ? new Date(now ?? dataUpdatedAt)
            : undefined
        }
        startLabel={startLabel}
        endNote={
          entryCompletionIsAmbiguous && (
            <span className="flex items-center gap-1">
              <Icon
                name={mode === 'paused' ? IconName.Pause : IconName.ClockAlert}
                size="sm"
              />
              {mode === 'paused' ? 'Paused' : 'Not detected'}
            </span>
          )
        }
      />
      {targetInvocationNote && (
        <div className="pb-1 text-xs">{targetInvocationNote}</div>
      )}
      {note && <div className="pb-1 text-xs">{note}</div>}
      {entry.type === 'Event: TransientError' && entry.error && (
        <ErrorBanner
          error={
            new RestateError(
              String(entry.error.message),
              entry.error.restateCode,
              true,
              entry.error?.stack,
            )
          }
          className="mb-1 w-full rounded-md bg-inverse-tint-subtle [&_*]:text-warning-subtle! [&_code]:border-transparent [&_code]:bg-backdrop [&_code]:mix-blend-normal [&_svg]:h-3.5 [&_svg]:w-3.5"
        />
      )}
    </div>
  );
}

export const ENTRY_COMMANDS_NAMES: {
  [K in CommandEntryType]: string;
} = {
  Input: '',
  GetState: 'get',
  GetEagerState: 'get',
  SetState: 'set',
  GetStateKeys: 'keys',
  GetEagerStateKeys: 'keys',
  ClearState: 'clear',
  ClearAllState: 'clearAll',
  Call: 'call',
  Run: 'run',
  Output: '',
  OneWayCall: 'send',
  Sleep: 'sleep',
  CompleteAwakeable: 'awakeable',
  Awakeable: 'awakeable',
  AttachInvocation: 'attach',
  Cancel: 'cancel',
  GetPromise: 'promise',
  PeekPromise: 'promise',
  CompletePromise: 'promise',
  GetLazyState: 'get',
  GetLazyStateKeys: 'keys',
  SendSignal: 'signal',
};

export const ENTRY_NOTIFICATIONS_NAMES: {
  [K in NotificationEntryType]: string;
} = {
  Call: 'call',
  Sleep: 'sleep',
  GetPromise: 'promise',
  PeekPromise: 'promise',
  CompletePromise: 'promise',
  CompleteAwakeable: 'awakeable',
  Run: 'run',
  AttachInvocation: 'attach',
  Cancel: 'cancel',
  CallInvocationId: '',
  GetLazyState: 'get',
  GetLazyStateKeys: 'keys',
  Signal: 'signal',
};

const ENTRY_COMMANDS_TITLES: {
  [K in CommandEntryType]: string;
} = {
  Input: '',
  GetState: 'Get State',
  GetEagerState: 'Get Eager State',
  SetState: 'Set State',
  GetStateKeys: 'Get State Keys',
  GetEagerStateKeys: 'Get Eager State Keys',
  ClearState: 'Clear State',
  ClearAllState: 'Clear All State',
  Call: 'Call',
  Run: 'Run',
  Output: 'Output',
  OneWayCall: 'Send',
  Sleep: 'Sleep',
  CompleteAwakeable: 'Complete Awakeable',
  Awakeable: 'Awakeable',
  AttachInvocation: 'Attach',
  Cancel: 'Cancel',
  GetPromise: 'Get Promise',
  PeekPromise: 'Peek Promise',
  CompletePromise: 'Complete Promise',
  GetLazyState: 'Get Lazy State',
  GetLazyStateKeys: 'Get Lazy State Keys',
  SendSignal: 'Send Signal',
};
const ENTRY_NOTIFICATIONS_TITLES: {
  [K in NotificationEntryType]: string;
} = {
  Call: 'Call completion at',
  Run: 'Run completion at',
  CallInvocationId: '',
  Sleep: 'Sleep  completion at',
  CompleteAwakeable: 'Awakeable completion at',
  AttachInvocation: 'Attach completion at',
  Cancel: 'Cancel signal',
  GetPromise: 'Get Promise completion at',
  PeekPromise: 'Peek Promise completion at',
  CompletePromise: 'Complete Promise completion at',
  GetLazyState: 'Get Lazy State completion at',
  GetLazyStateKeys: 'Get Lazy State Keys completion at',
  Signal: 'Signal completion at',
};

export const ENTRY_EVENTS_TITLES: {
  [K in EventEntryType]: string;
} = {
  'Event: TransientError': 'Retryable error at',
  Created: 'Created at',
  Running: 'Running',
  Retrying: 'Next retry at',
  Scheduled: 'Scheduled to run at',
  Suspended: 'Suspended',
  Paused: 'Paused',
  Pending: 'New',
  Completion: '',
  'Event: Paused': '',
  'Event: Suspended': 'Suspended at',
  Killed: 'Killed at',
};

export const ENTRY_EVENTS_ENTRY_LABELS: {
  [K in EventEntryType]: string;
} = {
  'Event: TransientError': 'Retryable error at',
  Created: 'Created at',
  Running: 'Running',
  Retrying: 'Next retry',
  Scheduled: 'Scheduled to run',
  Suspended: 'Suspended',
  Paused: 'Paused after',
  Pending: 'New',
  Completion: '',
  'Event: Paused': '',
  'Event: Suspended': 'Suspended at',
  Killed: 'Killed at',
};
