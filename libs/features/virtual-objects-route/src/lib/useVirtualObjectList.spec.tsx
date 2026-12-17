import { renderHook } from '@testing-library/react';
import {
  useTracksObjectStatus,
  useVirtualObjectList,
} from './useVirtualObjectList';

const { state } = vi.hoisted(() => ({
  state: {
    list: {} as Record<string, unknown>,
    request: undefined as unknown,
    options: undefined as { enabled?: boolean } | undefined,
    features: {} as Record<string, boolean>,
    previewed: [] as { key: string }[][],
  },
}));

vi.mock('@restate/data-access-admin-api', () => ({
  useVersion: () => ({ data: { features: state.features } }),
}));
vi.mock('@restate/data-access-admin-api-hooks', () => ({
  isServiceStateQuery: () => true,
  isVirtualObjectListQuery: () => true,
  useListVirtualObjectInstances: (
    request: unknown,
    options: { enabled?: boolean },
  ) => {
    state.request = request;
    state.options = options;
    return state.list;
  },
}));
vi.mock('@restate/features-state-object-route', () => ({
  stateObjectId: ({ service, key }: { service: string; key: string }) =>
    `${service}/${key}`,
  useStatePreviews: (pages: { key: string }[][]) => {
    state.previewed = pages;
    return { states: new Map(), isFetching: false };
  },
}));
vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}));

function loaded(pages: unknown[], hasNextPage = false) {
  return {
    data: { pages },
    hasNextPage,
    isPending: false,
    isFetching: false,
    error: null,
    dataUpdatedAt: 1,
    fetchNextPage: vi.fn(),
  };
}

const row = (key: string, status = 'idle') => ({
  service: 'acme.Cart',
  key,
  status,
  inbox: 0,
});

function list({
  services = ['acme.Cart'],
  status,
}: { services?: string[]; status?: 'running' } = {}) {
  return renderHook(() =>
    useVirtualObjectList({
      services,
      filters: [],
      stateFilters: [],
      status,
      sort: { field: 'last_enqueued_at', order: 'DESC' },
      tracksStatus: useTracksObjectStatus(),
    }),
  ).result.current;
}

describe('useVirtualObjectList', () => {
  beforeEach(() => {
    state.list = loaded([{ rows: [row('a', 'running'), row('b')] }]);
    state.features = {};
  });

  it('asks for the instances of the services, status and sort', () => {
    const result = list({ status: 'running' });

    expect(state.request).toEqual({
      services: ['acme.Cart'],
      filters: [],
      stateFilters: [],
      status: 'running',
      sort: { field: 'last_enqueued_at', order: 'DESC' },
    });
    expect(result.rows.map(({ key, status }) => [key, status])).toEqual([
      ['a', 'running'],
      ['b', 'idle'],
    ]);
  });

  it('asks for nothing without services', () => {
    state.list = { ...loaded([]), data: undefined, isPending: true };

    expect(list({ services: [] }).isPending).toBe(false);
    expect(state.options).toEqual({ enabled: false });
  });

  it('shows an instance once, on the page where it came first', () => {
    state.list = loaded(
      [
        { rows: [row('a', 'running'), row('b')] },
        { rows: [row('c'), { ...row('a'), isPastRetention: true }] },
      ],
      true,
    );
    const result = list();

    expect(result.rows.map(({ key }) => key)).toEqual(['a', 'b', 'c']);
    expect(result.rows[0]?.status).toBe('running');
    expect(state.previewed.map((page) => page.length)).toEqual([2, 1]);
  });

  it('loads the next page unless a request is running', () => {
    state.list = loaded([{ rows: [row('a')] }], true);
    list().loadMore();
    expect(state.list['fetchNextPage']).toHaveBeenCalledOnce();

    state.list = { ...loaded([{ rows: [row('a')] }], true), isFetching: true };
    list().loadMore();
    expect(state.list['fetchNextPage']).not.toHaveBeenCalled();
  });

  it('says when a page misses the instances that only have state', () => {
    expect(list().isIncomplete).toBe(false);
    state.list = loaded([{ rows: [row('a')], isIncomplete: true }]);
    expect(list().isIncomplete).toBe(true);
  });

  it('lists the instances without a status on a server without VQueues', () => {
    state.features = { vqueues: false };

    expect(list().rows[0]).not.toHaveProperty('status');
  });
});
