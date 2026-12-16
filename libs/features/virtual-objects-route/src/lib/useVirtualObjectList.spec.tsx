import { renderHook } from '@testing-library/react';
import { useVirtualObjectList } from './useVirtualObjectList';

const { queries } = vi.hoisted(() => ({
  queries: {
    retained: {} as Record<string, unknown>,
    pastRetention: {} as Record<string, unknown>,
    count: {} as Record<string, unknown>,
    pastRetentionOptions: undefined as { enabled?: boolean } | undefined,
    features: {} as Record<string, boolean>,
  },
}));

vi.mock('@restate/data-access-admin-api', () => ({
  useVersion: () => ({ data: { features: queries.features } }),
}));
vi.mock('@restate/data-access-admin-api-hooks', () => ({
  isVirtualObjectListQuery: () => true,
  useListVirtualObjectInstances: () => queries.retained,
  useListPastRetentionObjects: (
    _body: unknown,
    options: { enabled?: boolean },
  ) => {
    queries.pastRetentionOptions = options;
    return queries.pastRetention;
  },
  useSummarizeVirtualObjectInstances: () =>
    loaded({
      byStatus: {
        running: 1,
        'backing-off': 0,
        paused: 0,
        suspended: 0,
        queued: 0,
        idle: 1,
      },
    }),
  useCountPastRetentionObjects: () => queries.count,
}));
vi.mock('@restate/features-state-object-route', () => ({
  stateObjectId: ({ service, key }: { service: string; key: string }) =>
    `${service}/${key}`,
  useStatePreviews: () => ({ states: new Map(), isFetching: false }),
}));
vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}));

function loaded(data: unknown, hasNextPage = false) {
  return {
    data,
    hasNextPage,
    isSuccess: true,
    isPending: false,
    isError: false,
    error: null,
    dataUpdatedAt: 1,
    fetchNextPage: vi.fn(),
  };
}

function failed() {
  return {
    ...loaded(undefined),
    isSuccess: false,
    isError: true,
    error: new Error('Out of memory'),
  };
}

const retainedPage = {
  rows: [
    { service: 'acme.Cart', key: 'a', status: 'running', inbox: 0 },
    { service: 'acme.Cart', key: 'b', status: 'idle', inbox: 0 },
  ],
};
const pastRetentionPage = { objects: [{ service: 'acme.Cart', key: 'old' }] };

function list(order: 'ASC' | 'DESC' = 'DESC', status?: 'running' | 'idle') {
  return renderHook(() =>
    useVirtualObjectList({
      services: ['acme.Cart'],
      filters: [],
      stateFilters: [],
      status,
      sort: { field: 'last_enqueued_at', order },
    }),
  ).result.current;
}

const keys = ({ rows }: ReturnType<typeof list>) => rows.map(({ key }) => key);

describe('useVirtualObjectList', () => {
  beforeEach(() => {
    queries.retained = loaded({ pages: [retainedPage] });
    queries.pastRetention = loaded({ pages: [pastRetentionPage] });
    queries.count = loaded({ total: 5 });
    queries.features = {};
  });

  it('puts the objects past retention after the latest activity', () => {
    const result = list();

    expect(keys(result)).toEqual(['a', 'b', 'old']);
    expect(result.counts).toMatchObject({ total: 7, byStatus: { idle: 6 } });
    expect(result.isPartial()).toBe(false);
  });

  it('puts them first when the oldest activity comes first', () => {
    expect(keys(list('ASC'))).toEqual(['old', 'a', 'b']);
  });

  it('waits for the last page with activity before it lists them', () => {
    queries.retained = loaded({ pages: [retainedPage] }, true);
    const result = list();

    expect(queries.pastRetentionOptions).toEqual({ enabled: false });
    expect(keys(result)).toEqual(['a', 'b']);
    result.loadMore();
    expect(queries.retained['fetchNextPage']).toHaveBeenCalled();
  });

  it('waits for every object past retention when they come first', () => {
    queries.pastRetention = loaded({ pages: [pastRetentionPage] }, true);
    const result = list('ASC');

    expect(keys(result)).toEqual(['old']);
    result.loadMore();
    expect(queries.pastRetention['fetchNextPage']).toHaveBeenCalled();
  });

  it('lists only the other instances for a busy status', () => {
    expect(keys(list('DESC', 'running'))).toEqual(['a', 'b']);
    expect(queries.pastRetentionOptions).toEqual({ enabled: false });
  });

  it('shows an object once when it just got a new invocation', () => {
    queries.pastRetention = loaded({
      pages: [{ objects: [{ service: 'acme.Cart', key: 'a' }] }],
    });
    const result = list();

    expect(keys(result)).toEqual(['a', 'b']);
    expect(result.rows[0]?.status).toBe('running');
  });

  it('keeps the other instances when objects past retention fail to load', () => {
    queries.pastRetention = failed();
    queries.count = failed();
    const result = list('ASC');

    expect(keys(result)).toEqual(['a', 'b']);
    expect(result.pastRetentionError).toEqual(new Error('Out of memory'));
    expect(result.error).toBeNull();
    expect(result.isPartial('idle')).toBe(true);
    expect(result.isPartial('running')).toBe(false);
  });

  it('does not call objects idle on a server without VQueues', () => {
    queries.features = { vqueues: false };

    expect(keys(list())).toEqual(['a', 'b']);
    expect(queries.pastRetentionOptions).toEqual({ enabled: false });
  });
});
