import { useGetInvocationJournalWithInvocationV2 } from '@restate/data-access-admin-api-hooks';
import type { JournalEntryV2 } from '@restate/data-access-admin-api-spec';
import {
  ComponentType,
  memo,
  type MouseEventHandler,
  type ReactNode,
} from 'react';
import { AttachInvocation } from './entries/AttachInvocation';
import { Awakeable } from './entries/Awakeable';
import { Call } from './entries/Call';
import { CancelSignal } from './entries/CancelSignal';
import { ClearAllState } from './entries/ClearAllState';
import { ClearState } from './entries/ClearState';
import {
  CompleteAwakeable,
  CompleteAwakeableNotification,
} from './entries/CompleteAwakeable';
import { SignalNotification } from './entries/Signal';
import { SendSignal } from './entries/SendSignal';
import { CompletionNotification } from './entries/CompletionNotification';
import { TransientError } from './entries/TransientError';
import { CompletePromise } from './entries/CompletePromise';
import { GetPromise } from './entries/GetPromise';
import { GetState } from './entries/GetState';
import { GetLazyState } from './entries/GetLazyState';
import { GetStateKeys } from './entries/GetStateKeys';
import { GetLazyStateKeys } from './entries/GetLazyStateKeys';
import { OneWayCall } from './entries/OneWayCall';
import { Output } from './entries/Output';
import { PeekPromise } from './entries/PeekPromise';
import { Run } from './entries/Run';
import { Span } from './entries/Span';
import { Attempt } from './entries/Attempt';
import { Commit } from './entries/Commit';
import { SetState } from './entries/SetState';
import { Sleep } from './entries/Sleep';
import {
  CommandEntryType,
  EntryProps,
  EventEntryType,
  NotificationEntryType,
} from './entries/types';
import { Cancel } from './entries/Cancel';
import { LifeCycle } from './entries/LifeCycle';
import { NoCommandTransientError } from './entries/TransientError';
import { useJournalEntriesContext } from './JournalContext';
import { useFailureRelatedCommandIndex } from './useFailureRelatedCommandIndex';
import { tv } from '@restate/util-styles';
import {
  EntryCodecProvider,
  useJournalInvocation,
  isTargetInvocationEntry,
} from './entries/EntryCodecProvider';
import { RelativeTime } from './entries/RelativeTime';
import {
  JournalProblemMark,
  journalProblems,
  type JournalProblemTone,
} from './JournalProblemMark';

export const ENTRY_COMMANDS_COMPONENTS: {
  [K in CommandEntryType]:
    | ComponentType<
        EntryProps<Extract<JournalEntryV2, { type?: K; category?: 'command' }>>
      >
    | undefined;
} = {
  ClearState,
  OneWayCall,
  ClearAllState,
  GetState,
  GetEagerState: GetState,
  Call,
  SetState,
  Awakeable,
  Input: undefined,
  GetStateKeys,
  GetEagerStateKeys: GetStateKeys,
  Sleep,
  GetPromise,
  PeekPromise,
  CompletePromise,
  CompleteAwakeable,
  Run,
  Span,
  AttachInvocation,
  Output,
  Cancel,
  GetLazyState,
  GetLazyStateKeys,
  SendSignal,
};
export const ENTRY_NOTIFICATIONS_COMPONENTS: {
  [K in NotificationEntryType]:
    | ComponentType<
        EntryProps<
          Extract<JournalEntryV2, { type?: K; category?: 'notification' }>
        >
      >
    | undefined;
} = {
  Call: undefined,
  Sleep: undefined,
  GetPromise: undefined,
  PeekPromise: undefined,
  CompletePromise: undefined,
  CompleteAwakeable: CompleteAwakeableNotification,
  Run: undefined,
  AttachInvocation: undefined,
  Cancel: CancelSignal,
  CallInvocationId: undefined,
  GetLazyState: undefined,
  GetLazyStateKeys: undefined,
  Signal: SignalNotification,
};

export const ENTRY_EVENTS_COMPONENTS: {
  [K in EventEntryType]:
    | ComponentType<
        EntryProps<Extract<JournalEntryV2, { type?: K; category?: 'event' }>>
      >
    | undefined;
} = {
  Created: LifeCycle,
  Running: LifeCycle,
  Suspended: LifeCycle,
  Pending: LifeCycle,
  Completion: undefined,
  Retrying: LifeCycle,
  Scheduled: LifeCycle,
  Paused: LifeCycle,
  'Event: TransientError': NoCommandTransientError,
  'Event: Paused': undefined,
  'Event: Suspended': undefined,
  Killed: LifeCycle,
  Attempt,
  Commit,
};

function digitCount(n: number) {
  if (n === 0) return 1;
  return Math.floor(Math.log10(Math.abs(n))) + 1;
}

const styles = tv({
  base: 'peer group relative flex h-9 min-w-0 items-center border-b-transparent [&:not(:has([data-entry]>*))]:hidden',
  variants: {
    awaiting: {
      suspended: 'bg-emphasis/40',
      running: 'bg-info-subtle',
      none: '',
    },
    hasError: {
      true: 'bg-warning-subtle',
      false: '',
    },
  },
  defaultVariants: {
    awaiting: 'none',
    hasError: false,
  },
});

const DEPTH_INDENT_CH = 3;

const depthGuideStyles = tv({
  base: 'pointer-events-none absolute border-strong/70',
  variants: {
    isLast: {
      true: 'top-0 h-1/2 w-[0.9ch] rounded-bl-md border-b border-l',
      false: 'inset-y-0 border-l',
    },
  },
});

const STEP_INDENT_PX = 16;
const STEP_GUIDE_OFFSET_PX = 6;

function StepIndent({
  depth,
  nextDepth = 0,
}: {
  depth: number;
  nextDepth?: number;
}) {
  return (
    <div
      className="relative h-full shrink-0"
      style={{ width: depth * STEP_INDENT_PX }}
    >
      {Array.from({ length: depth }, (_, index) => index + 1).map((level) => (
        <div
          key={level}
          className={depthGuideStyles({
            isLast: level === depth && nextDepth < depth,
          })}
          style={{
            left: (level - 1) * STEP_INDENT_PX + STEP_GUIDE_OFFSET_PX,
          }}
        />
      ))}
    </div>
  );
}

function DepthGuides({
  depth,
  nextDepth = 0,
}: {
  depth: number;
  nextDepth?: number;
}) {
  return Array.from({ length: depth }, (_, index) => index + 1).map((level) => (
    <div
      key={level}
      className={depthGuideStyles({
        isLast: level === depth && nextDepth < depth,
      })}
      style={{ left: `${(level - 0.5) * DEPTH_INDENT_CH}ch` }}
    />
  ));
}

const lineNumberStyles = tv({
  base: '-mx-1 flex items-center px-1 hover:text-secondary',
  variants: {
    isSelected: {
      true: 'font-semibold text-primary',
      false: '',
    },
  },
});

const tailStyles = tv({
  slots: {
    base: 'relative min-w-20 flex-auto',
    line: 'absolute top-1/2 right-0 left-0 -translate-y-px border-b border-dashed border-strong/70',
  },
  variants: {
    fit: {
      none: {},
      plain: { base: '@max-[860px]/journal:min-w-3' },
      expand: {
        base: '@max-[860px]/journal:min-w-12.5 @max-[480px]/journal:min-w-9',
        line: '@max-[860px]/journal:right-7.5',
      },
    },
  },
  defaultVariants: {
    fit: 'none',
  },
});

const entryContentStyles = tv({
  base: 'flex max-w-fit min-w-0 flex-auto items-baseline gap-1 [&>*]:min-w-0',
  variants: {
    compact: {
      true: 'text-xs',
      false: '',
    },
  },
});

function isEntriesEqual(a?: JournalEntryV2, b?: JournalEntryV2) {
  return (
    a?.index === b?.index &&
    a?.type === b?.type &&
    a?.category === b?.category &&
    a?.start === b?.start
  );
}

interface JournalRowProps {
  invocation?: ReturnType<
    typeof useGetInvocationJournalWithInvocationV2
  >['data'];
  entry?: JournalEntryV2;
  depth: number;
  nextDepth?: number;
  isInStep?: boolean;
  parentCommand?: JournalEntryV2;
  compact?: boolean;
  showEventTime?: boolean;
  trailing?: ReactNode;
  problemTone?: JournalProblemTone;
  lineHref?: string;
  isLineSelected?: boolean;
  onLineClick?: MouseEventHandler<HTMLAnchorElement>;
}

export const Entry = memo(function Entry(props: JournalRowProps) {
  const shared = useJournalInvocation(props.invocation);
  return shared ? (
    <EntryContent {...props} failureCommandIndex={shared.failureCommandIndex} />
  ) : (
    <StandaloneEntry {...props} />
  );
});

function StandaloneEntry(props: JournalRowProps) {
  const { commandIndex } = useFailureRelatedCommandIndex(props.invocation);
  return <EntryContent {...props} failureCommandIndex={commandIndex} />;
}

function EntryContent({
  failureCommandIndex,
  invocation,
  entry,
  depth,
  nextDepth,
  isInStep = false,
  parentCommand,
  compact = false,
  showEventTime = false,
  trailing,
  problemTone,
  lineHref,
  isLineSelected = false,
  onLineClick,
}: JournalRowProps & { failureCommandIndex?: number }) {
  const length =
    invocation?.journal_commands_size ?? invocation?.journal_size ?? 1;
  const numOfDigits = digitCount(length);

  const isPaused = invocation?.status === 'paused';
  const { detail, disableAwaitingHighlight, disableExpand, isFit } =
    useJournalEntriesContext();
  const { base: tail, line: tailLine } = tailStyles({
    fit: !isFit
      ? 'none'
      : !disableExpand && isTargetInvocationEntry(entry) && entry.invocationId
        ? 'expand'
        : 'plain',
  });
  const EntrySpecificComponent = (
    entry?.type
      ? entry.category === 'command'
        ? ENTRY_COMMANDS_COMPONENTS[entry.type as CommandEntryType]
        : entry.category === 'notification'
          ? ENTRY_NOTIFICATIONS_COMPONENTS[entry.type as NotificationEntryType]
          : entry.category === 'event'
            ? ENTRY_EVENTS_COMPONENTS[entry.type as EventEntryType]
            : undefined
      : undefined
  ) as ComponentType<EntryProps<JournalEntryV2>> | undefined;

  if (!invocation || !entry) {
    return null;
  }
  const isStepRow = Boolean(entry.attemptKey) || isInStep;
  const isActorOutput =
    entry.type === 'Output' &&
    invocation.journal?.entries?.some(({ type }) => type === 'Attempt');

  const lineNumber =
    entry.category === 'command' && !isStepRow && !isActorOutput
      ? (entry.commandIndex ?? entry.index ?? 0)
      : undefined;
  const lineLabel = problemTone ? (
    <JournalProblemMark tone={problemTone} lineNumber={lineNumber} />
  ) : (
    lineNumber
  );

  return (
    <EntryCodecProvider entry={entry} invocation={invocation}>
      <div
        style={{
          paddingLeft: isStepRow ? 0 : `${depth * DEPTH_INDENT_CH}ch`,
        }}
        data-depth={Boolean(depth)}
        data-last-failure={
          (depth === 0 &&
            typeof failureCommandIndex === 'number' &&
            failureCommandIndex === entry.commandIndex) ||
          (depth === 0 &&
            typeof failureCommandIndex !== 'number' &&
            isEntriesEqual(
              entry,
              invocation.journal?.entries?.findLast(
                (entry) =>
                  detail.errors ||
                  !['Event: TransientError'].includes(String(entry?.type)),
              ),
            )) ||
          (depth === 0 &&
            invocation.completion_failure &&
            entry.type === 'Output') ||
          (depth === 0 &&
            invocation.status === 'failed' &&
            entry.commandIndex === (invocation.journal_commands_size || 0) - 1)
        }
        className={styles({
          awaiting:
            entry.isAwaitingOn && !disableAwaitingHighlight
              ? invocation.status === 'suspended'
                ? 'suspended'
                : invocation.status === 'running'
                  ? 'running'
                  : 'none'
              : 'none',
          hasError:
            Boolean(
              typeof failureCommandIndex === 'number' &&
              failureCommandIndex === entry.commandIndex,
            ) ||
            Boolean(
              isPaused &&
              typeof failureCommandIndex !== 'number' &&
              isEntriesEqual(
                entry,
                invocation.journal?.entries?.findLast(
                  (entry) =>
                    detail.errors ||
                    !['Event: TransientError'].includes(String(entry?.type)),
                ),
              ),
            ),
        })}
      >
        {!isStepRow && <DepthGuides depth={depth} nextDepth={nextDepth} />}
        <div
          style={{
            width: compact ? '2ch' : `${numOfDigits + 2}ch`,
            minWidth: isFit && !compact ? '2.25rem' : undefined,
          }}
          className="relative flex h-full shrink-0 items-center justify-center font-mono text-0.5xs text-faint"
        >
          {lineHref && lineNumber !== undefined ? (
            <a
              href={lineHref}
              onClick={onLineClick}
              tabIndex={-1}
              aria-current={isLineSelected ? 'location' : undefined}
              title={problemTone && journalProblems[problemTone].label}
              className={lineNumberStyles({ isSelected: isLineSelected })}
            >
              {lineLabel}
            </a>
          ) : (
            lineLabel
          )}
        </div>
        {isStepRow && depth > 0 && (
          <StepIndent depth={depth} nextDepth={nextDepth} />
        )}

        <div className={entryContentStyles({ compact })} data-entry>
          {entry.category === 'notification' && parentCommand ? (
            <CompletionNotification
              entry={entry}
              parentCommand={parentCommand}
              invocation={invocation}
              commandComponents={ENTRY_COMMANDS_COMPONENTS}
            />
          ) : entry.category === 'event' &&
            entry.type === 'Event: TransientError' &&
            parentCommand ? (
            <TransientError
              entry={entry}
              parentCommand={parentCommand}
              invocation={invocation}
              commandComponents={ENTRY_COMMANDS_COMPONENTS}
            />
          ) : EntrySpecificComponent ? (
            <EntrySpecificComponent entry={entry} invocation={invocation} />
          ) : null}
          {showEventTime && entry.type === 'Event: TransientError' && (
            <RelativeTime
              date={entry.start}
              tooltipTitle="Transient error"
              connector="at"
            />
          )}
        </div>
        {trailing}
        <div className={tail()}>
          <div className={tailLine()} />
        </div>
      </div>
    </EntryCodecProvider>
  );
}
