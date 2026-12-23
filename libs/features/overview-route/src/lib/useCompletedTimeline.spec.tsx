import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useCompletedTimeline } from './useCompletedTimeline';

const { useCompletedInvocationsTimelineV2Mock } = vi.hoisted(() => ({
  useCompletedInvocationsTimelineV2Mock: vi.fn(),
}));

vi.mock('@restate/data-access-admin-api-hooks', () => ({
  useCompletedInvocationsTimelineV2: useCompletedInvocationsTimelineV2Mock,
}));

const asOf = '2026-12-22T12:00:00.000Z';

function answerWith(
  succeededByBucket: Record<string, number>,
  isPlaceholderData = false,
) {
  useCompletedInvocationsTimelineV2Mock.mockImplementation(
    (request, { enabled }) => ({
      data: enabled
        ? {
            ...request,
            buckets: succeededByBucket[request.bucket]
              ? [
                  {
                    start: request.startTime,
                    outcome: 'succeeded',
                    count: succeededByBucket[request.bucket],
                  },
                ]
              : [],
            services: [],
          }
        : undefined,
      isError: false,
      isPlaceholderData,
    }),
  );
}

function renderTimeline(options?: { enabled?: boolean; retained?: number }) {
  return renderHook(() =>
    useCompletedTimeline({ asOf, enabled: true, retained: 10, ...options }),
  );
}

describe('useCompletedTimeline', () => {
  beforeEach(() => {
    useCompletedInvocationsTimelineV2Mock.mockReset();
  });

  it('keeps the past hour when something completed in it', () => {
    answerWith({ PT5M: 3, PT1H: 9 });

    const { result } = renderTimeline();

    expect(result.current.range).toBe('PT1H');
    expect(result.current.totals.total).toBe(3);
  });

  it('shows the past day when nothing completed in the past hour', () => {
    answerWith({ PT1H: 9 });

    const { result } = renderTimeline();

    expect(result.current.range).toBe('P1D');
    expect(result.current.totals.total).toBe(9);
  });

  it('keeps the range that was picked, even when it is empty', () => {
    answerWith({ PT1H: 9 });
    const { result } = renderTimeline();

    act(() => result.current.setRange('PT1H'));

    expect(result.current.range).toBe('PT1H');
    expect(result.current.totals.total).toBe(0);
  });

  it('waits for the current hour before it widens the range', () => {
    answerWith({ PT1H: 9 }, true);
    const { result, rerender } = renderTimeline();

    expect(result.current.range).toBe('PT1H');

    answerWith({ PT1H: 9 });
    rerender();

    expect(result.current.range).toBe('P1D');
  });

  it('goes back to the past hour when a day becomes too much to read', () => {
    answerWith({ PT1H: 9 });
    const { result, rerender } = renderHook(
      (retained: number) =>
        useCompletedTimeline({ asOf, enabled: true, retained }),
      { initialProps: 10 },
    );
    expect(result.current.range).toBe('P1D');

    rerender(2_000_000);

    expect(result.current.range).toBe('PT1H');
  });

  it.each([
    ['there are too many completions to read', { retained: 2_000_000 }],
    ['the number of completions is unknown', { retained: undefined }],
    ['the chart was not requested', { enabled: false }],
  ])('does not read a whole day when %s', (_, options) => {
    answerWith({ PT1H: 9 });

    const { result } = renderTimeline(options);

    expect(result.current.range).toBe('PT1H');
  });
});
