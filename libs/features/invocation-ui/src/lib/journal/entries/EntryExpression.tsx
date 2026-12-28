import type { JournalEntryV2 } from '@restate/data-access-admin-api-spec';
import { Expression, InputOutput } from '../Expression';
import { CommandEntryType } from './types';
import { ReactNode } from 'react';
import { Ellipsis } from '@restate/ui-loading';
import { Failure } from '../Failure';
import { Value } from '../Value';
import { tv } from '@restate/util-styles';
import { Icon, IconName } from '@restate/ui-icons';
import { HoverTooltip } from '@restate/ui-tooltip';
import { isEntryCompletionAmbiguous } from './isEntryCompletionAmbiguous';
import { useRestateContext } from '@restate/features-restate-context';
import { useGetInvocationJournalWithInvocationV2 } from '@restate/data-access-admin-api-hooks';
import { getFailureClassName, useIsFit } from '../fitRows';
import type { TargetInvocationFailure } from './useTargetInvocationFailure';

const NAME_COMMANDS_COMPONENTS: {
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

const CHAIN_COMMANDS_COMPONENTS: {
  [K in CommandEntryType]:
    | Record<NonNullable<JournalEntryV2['resultType']>, string>
    | undefined;
} = {
  Input: undefined,
  GetState: undefined,
  GetEagerState: undefined,
  SetState: undefined,
  GetStateKeys: undefined,
  GetEagerStateKeys: undefined,
  ClearState: undefined,
  ClearAllState: undefined,
  Call: undefined,
  Run: undefined,
  Output: undefined,
  OneWayCall: undefined,
  Sleep: undefined,
  CompleteAwakeable: { failure: 'reject', success: 'resolve', void: '' },
  Awakeable: undefined,
  AttachInvocation: undefined,
  Cancel: undefined,
  GetPromise: undefined,
  PeekPromise: undefined,
  CompletePromise: { failure: 'reject', success: 'resolve', void: '' },
  GetLazyState: undefined,
  GetLazyStateKeys: undefined,
  SendSignal: { failure: 'reject', success: 'resolve', void: '' },
};

const styles = tv({
  base: 'mr-2 overflow-hidden pr-0',
  variants: {
    isFit: {
      true: '@max-[860px]/journal:mr-1',
      false: '',
    },
  },
});

const errorStyles = tv({
  base: 'ml-1',
  variants: {
    isFit: {
      true: '',
      false: 'w-full min-w-6 grow-1 basis-20',
    },
  },
});

export function EntryExpression({
  entry,
  invocation,
  input: propInput,
  output: propOutput,
  inputParams,
  name,
  operationSymbol,
  chain,
  className,
  targetFailure,
}: {
  invocation?: ReturnType<
    typeof useGetInvocationJournalWithInvocationV2
  >['data'];
  entry?: JournalEntryV2;
  input?: ReactNode;
  output?: ReactNode;
  targetFailure?: TargetInvocationFailure;
  inputParams?: {
    paramName: string;
    placeholderLabel: string;
    title: string;
    isArray?: boolean;
    shouldStringified?: boolean;
    isBase64?: boolean;
  }[];
  name?: string;
  operationSymbol?: string;
  chain?: ReactNode;
  className?: string;
}) {
  const { EncodingWaterMark } = useRestateContext();
  const isFit = useIsFit();

  if (
    !entry ||
    (entry?.category !== 'command' &&
      !['CompleteAwakeable', 'Cancel', 'Signal'].includes(String(entry?.type)))
  ) {
    return null;
  }

  const input =
    propInput ||
    inputParams
      ?.filter(
        (param) =>
          (entry as any)[param.paramName] &&
          (!param.isArray || (entry as any)[param.paramName].length > 0),
      )
      .map((param) => {
        const paramValue = (entry as any)[param.paramName];

        const displayedValuedPlaceholder =
          typeof paramValue !== 'undefined' ? (
            typeof paramValue === 'string' && !param.shouldStringified ? (
              paramValue
            ) : (
              JSON.stringify(paramValue)
            )
          ) : (
            <span className="block bg-surface">{param.placeholderLabel}</span>
          );
        return (
          <InputOutput
            name={displayedValuedPlaceholder}
            popoverTitle={param.title}
            popoverContent={
              <Value
                value={paramValue}
                className="font-mono text-xs"
                isBase64={param.isBase64}
                showCopyButton
                portalId="expression-value"
              />
            }
            key={param.paramName}
            {...(EncodingWaterMark &&
              param.isBase64 && {
                waterMark: <EncodingWaterMark value={paramValue} />,
              })}
          />
        );
      })
      .reduce((p, c) => {
        if (p.length === 0) {
          return [c];
        }
        return [...p, ', ', c];
      }, [] as ReactNode[]);

  const { isAmbiguous: entryCompletionIsAmbiguous, mode } =
    isEntryCompletionAmbiguous(entry, invocation);

  const isPending =
    entry?.isPending &&
    !entryCompletionIsAmbiguous &&
    !(
      entry.type === 'Run' &&
      entry.category === 'command' &&
      invocation?.status !== 'running'
    );
  const shownTargetFailure =
    isPending && !entry.error ? targetFailure : undefined;

  return (
    <Expression
      namePrefix={''}
      name={
        NAME_COMMANDS_COMPONENTS[entry.type as CommandEntryType] || name || ''
      }
      operationSymbol={operationSymbol}
      prefix={
        entry.type === 'Output'
          ? entry.error || entry.resultType === 'failure'
            ? 'throws'
            : 'return '
          : undefined
      }
      {...(entry?.resultType && {
        chain:
          CHAIN_COMMANDS_COMPONENTS[entry.type as CommandEntryType]?.[
            entry.resultType
          ],
      })}
      className={styles({ className, isFit: isFit })}
      isFunction={entry.type !== 'Output'}
      isPending={Boolean(entry?.isPending)}
      input={input}
      output={
        <>
          {entryCompletionIsAmbiguous && (
            <HoverTooltip
              className="mr-1"
              content={
                mode === 'paused'
                  ? 'The invocation is paused'
                  : 'No completion recorded'
              }
            >
              <Icon
                name={mode === 'paused' ? IconName.Pause : IconName.ClockAlert}
                size="xs"
                tone="dimmed"
              />
            </HoverTooltip>
          )}
          {isPending && !shownTargetFailure && <Ellipsis />}
          {propOutput}
          {entry.error && entry.resultType !== 'failure' && (
            <Failure
              message={entry.error.message!}
              restate_code={entry.error.restateCode}
              stacktrace={entry.error.stack}
              metadata={entry.error.metadata}
              isRetrying={entry.isRetrying || entry.error.isTransient}
              className={getFailureClassName(
                isFit,
                entry.error.message,
                errorStyles({ isFit }),
              )}
            />
          )}
          {shownTargetFailure && (
            <Failure
              invocationId={shownTargetFailure.invocationId}
              commandIndex={shownTargetFailure.commandIndex}
              kind={shownTargetFailure.kind}
              title={shownTargetFailure.title}
              message={shownTargetFailure.message}
              restate_code={shownTargetFailure.restateCode}
              stacktrace={shownTargetFailure.stacktrace}
              isRetrying
              className={getFailureClassName(
                isFit,
                shownTargetFailure.message,
                errorStyles({ isFit }),
              )}
            />
          )}
        </>
      }
      chain={chain}
    />
  );
}
