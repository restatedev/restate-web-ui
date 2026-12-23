import type {
  Invocation,
  JournalEntryV2,
} from '@restate/data-access-admin-api-spec';
// eslint-disable-next-line no-restricted-imports
import {
  getState,
  getStateKeys,
  input,
  run,
  setState,
  clearAllState,
  clearState,
  call,
  sleep,
  oneWayCall,
  awakeable,
  completeAwakeable,
  completePromise,
  getPromise,
  peekPromise,
  output,
  signal,
  attachInvocation,
  type JournalRawEntryWithCommandIndex,
  sendSignal,
  event,
  notificationRun,
  notificationCompletePromise,
  notificationPeekPromise,
  notificationGetPromise,
  notificationAttachInvocation,
  notificationCall,
  notificationSleep,
  notificationCallInvocationId,
  getLazyState,
  notificationGetLazyState,
  getLazyStateKeys,
  notificationGetLazyStateKeys,
  assignGroupIds,
  type JournalEntryConversionContext,
} from '@restate/features-service-protocol';

export function convertJournalV2(
  entry: JournalRawEntryWithCommandIndex,
  nextEntries: JournalEntryV2[],
  invocation?: Invocation,
  context?: JournalEntryConversionContext,
): JournalEntryV2 {
  const convertedEntry = JOURNAL_ENTRY_CONVERT_MAP[entry.entry_type]?.(
    entry,
    nextEntries,
    invocation,
    context,
  );
  const newEntry =
    convertedEntry && convertedEntry !== entry
      ? convertedEntry
      : ({ ...entry } as JournalEntryV2);
  if (typeof entry.raw_length === 'number') {
    newEntry.size = entry.raw_length;
  }
  if (typeof newEntry?.completionId === 'number') {
    if (newEntry.category === 'command') {
      context?.completionEntryById.set(newEntry.completionId, newEntry);
    }
    if (context?.future?.completionGroupIdsById.has(newEntry.completionId)) {
      newEntry.isAwaitingOn = true;
    }
    assignGroupIds(
      newEntry,
      context?.future?.completionGroupIdsById.get(newEntry.completionId),
    );
  }
  return newEntry;
}

const JOURNAL_ENTRY_CONVERT_MAP: Partial<
  Record<
    JournalRawEntryWithCommandIndex['entry_type'],
    (
      entry: JournalRawEntryWithCommandIndex,
      nextEntries: JournalEntryV2[],
      invocation?: Invocation,
      context?: JournalEntryConversionContext,
    ) => JournalEntryV2 | undefined
  >
> = {
  Input: input,
  Output: output,
  GetState: getState,
  GetEagerState: getState,
  SetState: setState,
  GetStateKeys: getStateKeys,
  GetEagerStateKeys: getStateKeys,
  ClearState: clearState,
  ClearAllState: clearAllState,
  Sleep: sleep,
  GetPromise: getPromise,
  PeekPromise: peekPromise,
  CompletePromise: completePromise,
  OneWayCall: oneWayCall,
  Call: call,
  Awakeable: awakeable,
  CompleteAwakeable: completeAwakeable,
  Run: run,
  AttachInvocation: attachInvocation,

  'Event: Paused': event,
  'Event: TransientError': event,
  'Event: Suspended': event,

  'Command: Input': input,
  'Command: Output': output,
  'Command: GetState': getState,
  'Command: GetEagerState': getState,
  'Command: SetState': setState,
  'Command: GetStateKeys': getStateKeys,
  'Command: GetEagerStateKeys': getStateKeys,
  'Command: ClearState': clearState,
  'Command: ClearAllState': clearAllState,
  'Command: Sleep': sleep,
  'Command: GetPromise': getPromise,
  'Command: PeekPromise': peekPromise,
  'Command: CompletePromise': completePromise,
  'Command: OneWayCall': oneWayCall,
  'Command: Call': call,
  'Command: Awakeable': awakeable,
  'Command: CompleteAwakeable': completeAwakeable,
  'Command: Run': run,
  'Command: AttachInvocation': attachInvocation,
  'Command: GetLazyState': getLazyState,
  'Command: GetLazyStateKeys': getLazyStateKeys,
  'Command: SendSignal': sendSignal,
  'Notification: Signal': signal,
  'Notification: Call': notificationCall,
  'Notification: CallInvocationId': notificationCallInvocationId,
  'Notification: AttachInvocation': notificationAttachInvocation,
  'Notification: GetPromise': notificationGetPromise,
  'Notification: PeekPromise': notificationPeekPromise,
  'Notification: CompletePromise': notificationCompletePromise,
  'Notification: Run': notificationRun,
  'Notification: GetLazyState': notificationGetLazyState,
  'Notification: GetLazyStateKeys': notificationGetLazyStateKeys,
  'Notification: Sleep': notificationSleep,
  Event: event,

  'Command: GetInvocationOutput': undefined,
  'Command: Custom': undefined,
  GetInvocationOutput: undefined,
  Custom: undefined,
  CancelInvocation: undefined,
  GetCallInvocationId: undefined,
};

export const JOURNAL_EVENT_TYPES: ReadonlySet<string> = new Set(
  Object.entries(JOURNAL_ENTRY_CONVERT_MAP).flatMap(([type, convert]) =>
    typeof convert === 'function' && type.startsWith('Event: ')
      ? [type.slice('Event: '.length)]
      : [],
  ),
);
