import {
  getPollInterval,
  isCompletedInvocationStatus,
  isMissingInvocation,
  type InvocationStatusDetailsData,
  type useGetInvocationsJournalWithInvocationsV2,
} from '@restate/data-access-admin-api-hooks';

const LIVE_REFETCH_MIN_MS = 1_000;
const LIVE_REFETCH_MAX_MS = 10_000;
const ENTRIES_PER_REFETCH_MS = 10;

type JournalInvocation = ReturnType<
  typeof useGetInvocationsJournalWithInvocationsV2
>['data'][string];

type PollState<Data> = Parameters<typeof getPollInterval>[0] & {
  data: Data | undefined;
};

function getLiveRefetchInterval(entryCount = 0) {
  return Math.min(
    LIVE_REFETCH_MAX_MS,
    Math.max(LIVE_REFETCH_MIN_MS, entryCount / ENTRIES_PER_REFETCH_MS),
  );
}

export function getJournalPollInterval(state: PollState<JournalInvocation>) {
  const { data } = state;
  return data?.completed_at && data.journal?.isComplete
    ? false
    : getPollInterval(
        state,
        getLiveRefetchInterval(data?.journal?.entries?.length),
      );
}

export function getReferencedInvocationsPollInterval(
  invocationIds: string[],
  state: PollState<InvocationStatusDetailsData>,
  areAllInvocationsCompleted: boolean,
) {
  const { data } = state;
  const openInvocationIds = invocationIds.filter(
    (id) => !isCompletedInvocationStatus(data?.invocations[id]?.status),
  );
  if (openInvocationIds.some((id) => !isMissingInvocation(data, id))) {
    return getPollInterval(state, LIVE_REFETCH_MIN_MS);
  }
  return openInvocationIds.length > 0 && !areAllInvocationsCompleted
    ? getPollInterval(state, LIVE_REFETCH_MAX_MS)
    : false;
}
