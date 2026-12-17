import {
  Invocation,
  JournalEntryV2,
} from '@restate/data-access-admin-api-spec';
import { Button } from '@restate/ui-button';
import { DropdownSection } from '@restate/ui-dropdown';
import { Popover, PopoverContent, PopoverTrigger } from '@restate/ui-popover';
import { ComponentType } from 'react';
import { Badge } from '@restate/ui-badge';
import { Failure } from '../Failure';
import { CommandEntryType, EntryProps } from './types';
import { EntryCodecProvider } from './EntryCodecProvider';
import { getJournalErrorKind, isInvocationHeldUp } from '../../lastErrorKind';

function isTransientError(
  entry: JournalEntryV2,
): entry is Extract<
  JournalEntryV2,
  { type?: 'Event: TransientError'; category?: 'event' }
> {
  return entry.type === 'Event: TransientError' && entry.category === 'event';
}

function isPausedError(
  entry: JournalEntryV2,
): entry is Extract<JournalEntryV2, { type?: 'Paused'; category?: 'event' }> {
  return entry.type === 'Paused' && entry.category === 'event';
}

export function TransientError({
  entry,
  parentCommand,
  invocation,
  commandComponents,
}: {
  entry: JournalEntryV2;
  parentCommand?: JournalEntryV2;
  invocation?: Invocation;
  commandComponents: {
    [K in CommandEntryType]:
      | ComponentType<
          EntryProps<
            Extract<JournalEntryV2, { type?: K; category?: 'command' }>
          >
        >
      | undefined;
  };
}) {
  const commandIndex = parentCommand?.commandIndex;
  const CommandComponent = parentCommand?.type
    ? (commandComponents[parentCommand.type as CommandEntryType] as
        | ComponentType<EntryProps<JournalEntryV2>>
        | undefined)
    : undefined;

  if (isTransientError(entry) || isPausedError(entry)) {
    return (
      <div className="item-center mr-2 flex gap-2">
        <Badge
          intent="warning"
          size="sm"
          className="gap-0 truncate px-0 py-0 font-sans font-normal"
        >
          {parentCommand && typeof commandIndex === 'number' && (
            <Popover>
              <PopoverTrigger>
                <Button
                  className="my-[-0.5px] translate-x-[-0.5px] rounded-md px-1 py-0 font-mono text-xs text-subtle"
                  variant="secondary"
                >
                  <div className="flex h-5 items-center">#{commandIndex}</div>
                </Button>
              </PopoverTrigger>
              <PopoverContent>
                <DropdownSection
                  className="relative px-3 py-2 pr-8 text-0.5xs"
                  title={
                    <span className="text-2xs text-subtle uppercase">{`Command #${commandIndex}`}</span>
                  }
                >
                  {CommandComponent && (
                    <EntryCodecProvider
                      entry={parentCommand}
                      invocation={invocation}
                    >
                      <CommandComponent
                        entry={parentCommand}
                        invocation={invocation}
                      />
                    </EntryCodecProvider>
                  )}
                </DropdownSection>
              </PopoverContent>
            </Popover>
          )}
          <Failure
            title={isPausedError(entry) ? 'Paused after' : 'Transient failure'}
            invocationId={invocation?.id}
            commandIndex={commandIndex}
            kind={
              isInvocationHeldUp(invocation)
                ? getJournalErrorKind(entry, commandIndex)
                : undefined
            }
            restate_code={String(
              entry.relatedRestateErrorCode ||
                entry.code ||
                entry?.error?.restateCode ||
                entry?.error?.code ||
                '',
            )}
            stacktrace={entry.stack || entry?.error?.stack}
            message={Array.from(new Set([entry.message, entry?.error?.message]))
              .filter(Boolean)
              .join('\n\n')}
            isRetrying
            className="my-[-2px] ml-0 h-5 rounded-md border-none bg-transparent py-0 text-2xs shadow-none hover:bg-warning-muted pressed:bg-warning-emphasis/50"
          />
        </Badge>
      </div>
    );
  }

  return null;
}

export function NoCommandTransientError({
  entry,
  invocation,
}: EntryProps<
  Extract<
    JournalEntryV2,
    { type?: 'Event: TransientError'; category?: 'event' }
  >
>) {
  if (
    isTransientError(entry) &&
    (entry.relatedCommandIndex === undefined ||
      !invocation?.journal?.entries?.some(
        (e) =>
          e.commandIndex === entry.relatedCommandIndex &&
          Number(e.index) < Number(entry.index),
      ))
  ) {
    return (
      <div className="item-center mr-2 flex gap-2">
        <Badge
          intent="warning"
          size="sm"
          className="gap-0 truncate px-0 py-0.5 font-sans font-normal"
        >
          <Failure
            title="Transient failure"
            invocationId={invocation?.id}
            kind={
              isInvocationHeldUp(invocation)
                ? getJournalErrorKind(entry)
                : undefined
            }
            restate_code={String(
              entry.relatedRestateErrorCode ||
                entry.code ||
                entry?.error?.restateCode ||
                entry?.error?.code ||
                '',
            )}
            stacktrace={entry?.stack || entry?.error?.stack}
            message={Array.from(new Set([entry.message, entry?.error?.message]))
              .filter(Boolean)
              .join('\n\n')}
            isRetrying
            className="my-[-2px] ml-0 h-5 rounded-md border-none bg-transparent py-0 text-2xs shadow-none hover:bg-warning-muted pressed:bg-warning-emphasis/50"
          />
        </Badge>
      </div>
    );
  }

  return null;
}
