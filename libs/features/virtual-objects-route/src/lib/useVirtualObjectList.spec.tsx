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
    limits: [] as number[],
  },
}));

vi.mock('@restate/data-access-admin-api', () => ({
  useVersion: () => ({ data: { features: state.features } }),
}));
vi.mock('@restate/data-access-admin-api-hooks', () => ({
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
  useObjectTable: (
    list: { isPending: boolean },
    pages: { rows: unknown[]; limit: number }[],
  ) => {
    state.limits = pages.map(({ limit }) => limit);
    return {
      rows: pages.flatMap(({ rows }) => rows),
      isPending: list.isPending,
    };
  },
}));

function loaded(pages: unknown[]) {
  return { data: { pages }, isPending: false };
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

  it('keeps loading after a short page, but not after an empty one', () => {
    state.list = loaded([{ rows: [row('a'), row('b')] }, { rows: [] }]);
    list();

    expect(state.limits).toEqual([2, 250]);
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
