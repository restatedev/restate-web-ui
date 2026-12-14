import { JournalEntryV2 } from '@restate/data-access-admin-api-spec';
import { ServiceTarget } from '@restate/features-service-target';
import { EntryProps } from './types';
import { Expression, InputOutput } from '../Expression';
import { InvocationId } from '../../InvocationId';
import { useDurationSinceLastSnapshot } from '@restate/util-snapshot-time';
import { formatDurations } from '@restate/util-intl';
import { DateTooltip } from '@restate/ui-tooltip';
import { tv } from '@restate/util-styles';
import { EntryExpression } from './EntryExpression';
import { LazyJournalEntryPayload } from './LazyJournalEntryPayload';
import { Value } from '../Value';
import { useJournalEntriesContext } from '../JournalContext';
import { ExpandInvocationButton } from './ExpandInvocationButton';
import { useIsFit } from '../fitRows';
import { FitServiceTarget } from './FitServiceTarget';

const styles = tv({
  base: 'relative flex flex-auto flex-row items-center gap-1.5 pr-2',
  variants: {
    canExpand: { true: 'pr-9', false: '' },
    isFit: { true: '@max-[860px]/journal:pr-0', false: '' },
  },
});

const expressionStyles = tv({
  base: 'min-w-0',
  variants: {
    isFit: {
      true: '@max-[860px]/journal:mr-px',
      false: '',
    },
  },
});

const chainStyles = tv({
  base: '',
  variants: {
    isFit: {
      true: '',
      false: 'pr-0 [&>*>*>*]:flex-auto',
    },
  },
});

const invocationStyles = tv({
  base: '-ml-1',
  variants: {
    isFit: {
      true: 'shrink-0 @max-[860px]/journal:mr-px @max-[860px]/journal:-ml-1.5 [&_[data-invocation-icon]]:size-5.5 [&_[data-invocation-icon]]:rounded-md [&_[data-invocation-icon]>svg]:p-0.5 [&_[data-invocation-icon]>svg]:text-secondary',
      false: '',
    },
  },
});

export function OneWayCall({
  entry,
  invocation,
  className,
}: EntryProps<
  Extract<JournalEntryV2, { type?: 'OneWayCall'; category?: 'command' }>
>) {
  const durationSinceLastSnapshot = useDurationSinceLastSnapshot();
  const { disableExpand } = useJournalEntriesContext();
  const isFit = useIsFit();

  const invokeTime = entry.invokeTime ?? entry.start;
  const { isPast, ...parts } = invokeTime
    ? durationSinceLastSnapshot(invokeTime)
    : { isPast: undefined };
  const duration = invokeTime ? formatDurations(parts) : undefined;

  return (
    <>
      <div
        className={styles({
          className,
          canExpand: !disableExpand && Boolean(entry.invocationId),
          isFit: isFit,
        })}
      >
        <EntryExpression
          entry={entry}
          invocation={invocation}
          input={
            <>
              {entry.name && (
                <InputOutput
                  name={JSON.stringify(entry.name)}
                  popoverTitle={'Name'}
                  popoverContent={
                    <Value
                      value={entry.name}
                      className="font-mono text-xs"
                      showCopyButton
                      portalId="expression-value"
                    />
                  }
                />
              )}
              {entry.name && ', '}
              {entry.serviceName &&
                entry.handlerName &&
                (isFit ? (
                  <FitServiceTarget
                    scope={entry.scope}
                    service={entry.serviceName}
                    serviceKey={entry.serviceKey}
                    handler={entry.handlerName}
                  />
                ) : (
                  <ServiceTarget
                    scope={entry.scope}
                    service={entry.serviceName}
                    serviceKey={entry.serviceKey}
                    handler={entry.handlerName}
                    showHandler={false}
                    density="compact"
                    className="mx-0.5"
                    chipClassName="font-sans text-2xs not-italic"
                  />
                ))}
            </>
          }
          chain={
            <Expression
              name={'.' + entry.handlerName}
              operationSymbol=""
              isInline
              className={chainStyles({ isFit })}
              input={
                <LazyJournalEntryPayload.Input
                  invocationId={invocation?.id}
                  entry={entry}
                  title="Input"
                  isBase64
                />
              }
            />
          }
          className={expressionStyles({ isFit: isFit })}
        />
        {entry.invocationId && (
          <InvocationId
            id={entry.invocationId}
            className={invocationStyles({ isFit: isFit })}
            size="icon"
          />
        )}
        {duration && invokeTime && !isPast && (
          <div className="ml-auto inline-flex items-center gap-[0.5ch] truncate font-sans text-xs">
            {!isPast && <span className="font-normal text-muted">in </span>}
            <DateTooltip
              date={new Date(invokeTime)}
              title={'Call scheduled at'}
            >
              {duration}
            </DateTooltip>
            {isPast && <span className="font-normal text-muted"> ago</span>}
          </div>
        )}
      </div>
      <ExpandInvocationButton
        invocationId={entry.invocationId}
        parentInvocationId={invocation?.id}
        attemptKey={entry.attemptKey}
      />
    </>
  );
}
