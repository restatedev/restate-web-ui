import { useSummaryInvocationsV2 } from '@restate/data-access-admin-api-hooks';

export const HELD_UP_STATUSES = [
  'new',
  'backing-off',
  'paused',
  'ready',
  'yielded',
] as const;

export function useHeldUpCount() {
  const { data } = useSummaryInvocationsV2(
    {
      view: 'count',
      mode: { type: 'sampled', sampleSize: 1_000_000 },
      filters: [
        {
          field: 'status',
          type: 'STRING_LIST',
          operation: 'IN',
          value: [...HELD_UP_STATUSES],
        },
      ],
    },
    { refetchInterval: 30_000, refetchOnWindowFocus: false },
  );
  return data?.total;
}
