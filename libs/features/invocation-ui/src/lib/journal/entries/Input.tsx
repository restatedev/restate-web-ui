import { JournalEntryV2 } from '@restate/data-access-admin-api-spec';
import {
  CodecOptionsProvider,
  type RestateCodecOptions,
} from '@restate/features-codec';
import { EntryProps } from './types';
import { tv } from '@restate/util-styles';
import { EntryExpression } from './EntryExpression';
import { Icon, IconName } from '@restate/ui-icons';
import {
  JournalProblemMark,
  type JournalProblemTone,
} from '../JournalProblemMark';
import { LazyJournalEntryPayload } from './LazyJournalEntryPayload';

const inputStyles = tv({
  base: '',
  slots: {
    root: 'ml-2 flex max-w-full flex-none items-center self-center [font-size:inherit] **:data-target:font-sans **:data-target:font-medium',
    expression: 'flex min-w-0 translate-y-px items-center',
  },
});

type InputProps = Partial<
  EntryProps<Extract<JournalEntryV2, { type?: 'Input'; category?: 'command' }>>
> & { problemTone?: JournalProblemTone };

export function Input({
  entry,
  invocation,
  className,
  problemTone,
}: InputProps) {
  const handlerName = invocation?.target_handler_name;
  const codecOptions = entry
    ? ({
        service: {
          value: {
            name: invocation?.target_service_name,
          },
        },
        deploymentId: {
          value:
            invocation?.pinned_deployment_id ??
            invocation?.last_attempt_deployment_id,
        },
        key: invocation?.target_service_key,
        handler: {
          value: {
            name: handlerName,
          },
        },
        command: { type: entry.type },
      } satisfies RestateCodecOptions)
    : undefined;
  const { root, expression } = inputStyles();
  const icon = problemTone ? (
    <JournalProblemMark tone={problemTone} />
  ) : (
    <Icon name={IconName.Function} size="lg" tone="subtle" className="mr-0.5" />
  );

  return (
    <div className={root({ className })}>
      {entry ? (
        <div className={expression()}>
          {icon}
          <EntryExpression
            entry={entry}
            invocation={invocation}
            name={invocation?.target_handler_name}
            operationSymbol={''}
            input={
              <CodecOptionsProvider options={codecOptions}>
                <LazyJournalEntryPayload.Input
                  invocationId={invocation?.id}
                  entry={entry}
                  title="Input"
                  isBase64
                />
              </CodecOptionsProvider>
            }
          />
          <div data-fill />
        </div>
      ) : (
        <div className="flex font-medium italic">
          {icon}
          {invocation?.target_handler_name}
        </div>
      )}
    </div>
  );
}
