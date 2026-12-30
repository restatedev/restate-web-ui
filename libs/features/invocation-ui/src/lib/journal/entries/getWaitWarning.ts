import type {
  InvocationFuture,
  JournalEntryV2,
} from '@restate/data-access-admin-api-spec';
import type { EntryProps } from './types';

function getAwaitedKeys(future: InvocationFuture): string[] {
  return Object.values(future).flatMap((awaited) =>
    Array.isArray(awaited)
      ? awaited.flatMap(getAwaitedKeys)
      : Object.entries(awaited).map(([type, id]) => `${type}:${id}`),
  );
}

function getNotificationKey(entry: JournalEntryV2) {
  if (entry.type === 'Cancel') {
    return 'SignalIndex:1';
  }
  if ('signalName' in entry) {
    return `SignalName:${entry.signalName}`;
  }
  if ('signalIndex' in entry) {
    return `SignalIndex:${entry.signalIndex}`;
  }
  return `CompletionId:${entry.completionId}`;
}

export function getWaitWarning(
  signalName: string,
  invocation: EntryProps<JournalEntryV2>['invocation'],
) {
  const future = invocation?.last_awaiting_on_future_json;
  if (!future) {
    return undefined;
  }
  const entries = invocation.journal?.entries ?? [];
  const lastProgress = entries.findLastIndex(
    ({ category, type }) => category === 'command' || type === 'Run',
  );
  const arrived = new Set(
    entries
      .slice(lastProgress + 1)
      .filter((entry) => entry.category === 'notification' && !entry.isPending)
      .map(getNotificationKey),
  );
  if (arrived.has(`SignalName:${signalName}`)) {
    return 'A signal with this name has already arrived, so another one may complete a later wait.';
  }
  if (getAwaitedKeys(future).some((key) => arrived.has(key))) {
    return 'This wait may already be over, so the signal may complete a later wait for the same name.';
  }
  return undefined;
}
