import type {
  components,
  JournalEntryV2,
} from '@restate/data-access-admin-api-spec';
import {
  useGetInvocationJournalWithInvocationV2,
  useGetInvocationStatusDetails,
} from '@restate/data-access-admin-api-hooks';
import {
  CodecOptionsProvider,
  useResolvedCodecOptions,
  StaticCodecOptionsProvider,
  type RestateCodecOptions,
} from '@restate/features-codec';
import { createContext, use, useMemo, type PropsWithChildren } from 'react';
import { useJournalEntriesContext } from '../JournalContext';

type Invocation = ReturnType<
  typeof useGetInvocationJournalWithInvocationV2
>['data'];

type TargetInvocationEntry = Extract<
  JournalEntryV2,
  {
    category?: 'command';
    type?: 'Call' | 'OneWayCall' | 'AttachInvocation';
  }
>;

export function isTargetInvocationEntry(
  entry?: JournalEntryV2,
): entry is TargetInvocationEntry {
  return (
    entry?.category === 'command' &&
    (entry.type === 'Call' ||
      entry.type === 'OneWayCall' ||
      entry.type === 'AttachInvocation')
  );
}

function getEntryCodecTarget(
  entry?: JournalEntryV2,
  invocation?: Invocation,
  targetInvocation?: components['schemas']['InvocationStatusResult'],
) {
  if (isTargetInvocationEntry(entry)) {
    return {
      service:
        targetInvocation?.targetServiceName ??
        (entry as { serviceName?: string }).serviceName,
      key:
        targetInvocation?.targetServiceKey ??
        (entry as { serviceKey?: string }).serviceKey,
      handlerName:
        targetInvocation?.targetHandlerName ??
        (entry as { handlerName?: string }).handlerName,
      deploymentId: entry.invocationId
        ? (targetInvocation?.pinnedDeploymentId ??
          targetInvocation?.lastAttemptDeploymentId)
        : undefined,
    };
  }

  return {
    service: invocation?.target_service_name,
    key: invocation?.target_service_key,
    handlerName: invocation?.target_handler_name,
    deploymentId:
      invocation?.pinned_deployment_id ??
      invocation?.last_attempt_deployment_id,
  };
}

function getEntryCodecCommand(
  entry?: JournalEntryV2,
): RestateCodecOptions['command'] {
  if (!entry) {
    return undefined;
  }

  switch (entry.type) {
    case 'SetState':
    case 'GetState':
    case 'GetEagerState':
    case 'GetLazyState':
      return { type: entry.type, name: (entry as { key?: string }).key };
    case 'GetPromise':
    case 'PeekPromise':
    case 'CompletePromise':
      return {
        type: entry.type,
        name: (entry as { promiseName?: string }).promiseName,
      };
    case 'Awakeable':
    case 'CompleteAwakeable':
      return { type: entry.type, name: (entry as { id?: string }).id };
    case 'Signal':
    case 'SendSignal':
      return {
        type: entry.type,
        name: (entry as { signalName?: string }).signalName,
      };
    case 'Run':
    case 'Call':
    case 'OneWayCall':
      return { type: entry.type, name: (entry as { name?: string }).name };
    default:
      return { type: entry.type };
  }
}

function getCodecOptions(
  entry?: JournalEntryV2,
  invocation?: Invocation,
  targetInvocation?: ReturnType<typeof useGetInvocationStatusDetails>,
) {
  const { service, key, handlerName, deploymentId } = getEntryCodecTarget(
    entry,
    invocation,
    targetInvocation?.data,
  );
  return entry || invocation
    ? ({
        service: {
          value: {
            name: service,
          },
        },
        deploymentId: {
          value: deploymentId,
          isPending: targetInvocation?.isPending ?? false,
          error: targetInvocation?.error ?? null,
        },
        key,
        handler: {
          value: {
            name: handlerName,
          },
        },
        command: getEntryCodecCommand(entry),
      } satisfies RestateCodecOptions)
    : undefined;
}

const JournalInvocationContext = createContext<{
  invocation: Invocation;
  options: RestateCodecOptions | undefined;
  failureCommandIndex?: number;
} | null>(null);

export function JournalInvocationProvider({
  invocation,
  failureCommandIndex = invocation?.last_failure_related_command_index,
  children,
}: PropsWithChildren<{
  invocation: Invocation;
  failureCommandIndex?: number;
}>) {
  const options = useMemo(
    () => getCodecOptions(undefined, invocation),
    [invocation],
  );
  const resolved = useResolvedCodecOptions(options);
  const value = useMemo(
    () => ({ invocation, options: resolved, failureCommandIndex }),
    [invocation, resolved, failureCommandIndex],
  );
  return (
    <JournalInvocationContext value={value}>
      {children}
    </JournalInvocationContext>
  );
}

export function useJournalInvocation(invocation: Invocation) {
  const shared = use(JournalInvocationContext);
  return invocation && invocation === shared?.invocation ? shared : undefined;
}

function TargetEntryCodecProvider({
  entry,
  invocation,
  children,
}: PropsWithChildren<{
  entry: TargetInvocationEntry;
  invocation?: Invocation;
}>) {
  const { referenceInvocationId } = useJournalEntriesContext();
  const target = useGetInvocationStatusDetails(
    entry.invocationId,
    referenceInvocationId ?? invocation?.id,
  );
  return (
    <CodecOptionsProvider options={getCodecOptions(entry, invocation, target)}>
      {children}
    </CodecOptionsProvider>
  );
}

export function EntryCodecProvider({
  entry,
  invocation,
  children,
}: PropsWithChildren<{
  entry?: JournalEntryV2;
  invocation?: Invocation;
}>) {
  const shared = useJournalInvocation(invocation);
  if (isTargetInvocationEntry(entry)) {
    return (
      <TargetEntryCodecProvider entry={entry} invocation={invocation}>
        {children}
      </TargetEntryCodecProvider>
    );
  }

  if (entry && shared?.options) {
    return (
      <StaticCodecOptionsProvider
        options={{ ...shared.options, command: getEntryCodecCommand(entry) }}
      >
        {children}
      </StaticCodecOptionsProvider>
    );
  }
  return (
    <CodecOptionsProvider options={getCodecOptions(entry, invocation)}>
      {children}
    </CodecOptionsProvider>
  );
}
