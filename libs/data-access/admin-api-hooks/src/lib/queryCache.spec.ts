import { QueryCache, QueryClient, QueryObserver } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import {
  metaQueryKey,
  setMetaFallback,
  uiQueryOptions,
} from '@restate/data-access-admin-api';
import { invocationJournalQuery } from '@restate/data-access-query';
import { queryCacheOnSuccess } from './queryCache';

const journalKey = (baseUrl: string): readonly unknown[] =>
  uiQueryOptions(invocationJournalQuery, baseUrl, {
    invocationId: 'inv-a',
    withVqueueSnapshot: true,
  }).queryKey;

describe('queryCacheOnSuccess', () => {
  it('replaces the matching invocation row from a VQueue snapshot', async () => {
    const queryClient = new QueryClient();
    const listQueryKey = ['/query/v2/invocations', { page: 1 }] as const;
    const page = (rows: { id: string; status: string }[]) => ({
      rows,
      limit: 100,
      mode: 'exact',
      isPartial: false,
    });
    const list = {
      pages: [
        page([{ id: 'inv-b', status: 'running' }]),
        page([{ id: 'inv-a', status: 'scheduled' }]),
      ],
      pageParams: [undefined, { value: '2026-01-01T00:00:00.000Z', ids: [] }],
    };
    await queryClient.fetchQuery({
      queryKey: listQueryKey,
      queryFn: async () => list,
      meta: { method: 'post' },
    });
    const vqueueData = {
      focusedInvocation: { id: 'inv-a', status: 'running' },
    };
    const vqueueQueryKey = [
      '/query/vqueues/{vqueueId}',
      { vqueueId: 'vq-a', focusEntryId: 'inv-a' },
    ] as const;
    await queryClient.fetchQuery({
      queryKey: vqueueQueryKey,
      queryFn: async () => vqueueData,
      meta: { method: 'get' },
    });
    const vqueueQuery = queryClient.getQueryCache().find({
      queryKey: vqueueQueryKey,
      exact: true,
    });

    expect(vqueueQuery).toBeDefined();
    if (!vqueueQuery) throw new Error('Expected VQueue query');
    queryCacheOnSuccess(queryClient, vqueueData, vqueueQuery);

    expect(queryClient.getQueryData(listQueryKey)).toEqual({
      ...list,
      pages: [list.pages[0], page([{ id: 'inv-a', status: 'running' }])],
    });
  });

  describe('when a journal poll returns an invocation', () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    const LIST_KEY = ['/query/v2/invocations', { page: 1 }] as const;
    const JOURNAL_KEY = journalKey('http://localhost:9070');

    async function setup(rows: { id: string; status: string }[]) {
      const queryClient = new QueryClient({
        defaultOptions: { queries: { retry: false } },
      });
      await queryClient.fetchQuery({
        queryKey: LIST_KEY,
        queryFn: async () => ({
          pages: [{ rows, limit: 100 }],
          pageParams: [undefined],
        }),
        meta: { method: 'post' },
      });
      const journal = { id: 'inv-a', status: 'completed', journal: {} };
      await queryClient.fetchQuery({
        queryKey: JOURNAL_KEY,
        queryFn: async () => journal,
        meta: { method: 'get' },
      });
      const journalQuery = queryClient
        .getQueryCache()
        .find({ queryKey: JOURNAL_KEY, exact: true });
      if (!journalQuery) throw new Error('Expected journal query');
      const listState = () =>
        queryClient.getQueryCache().find({ queryKey: LIST_KEY, exact: true })
          ?.state;
      const poll = () =>
        queryCacheOnSuccess(queryClient, journal, journalQuery);
      return { queryClient, listState, poll };
    }

    it('updates the row and keeps the fetch time of the list', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      const { listState, poll } = await setup([
        { id: 'inv-a', status: 'running' },
      ]);
      const fetchedAt = listState()?.dataUpdatedAt;
      vi.setSystemTime(Date.now() + 60_000);

      poll();

      expect(listState()?.data).toEqual({
        pages: [{ rows: [{ id: 'inv-a', status: 'completed' }], limit: 100 }],
        pageParams: [undefined],
      });
      expect(listState()?.dataUpdatedAt).toBe(fetchedAt);
    });

    it('leaves lists without the invocation alone', async () => {
      const { listState, poll } = await setup([
        { id: 'inv-b', status: 'running' },
      ]);
      const before = listState();

      poll();

      expect(listState()).toBe(before);
    });

    it('leaves invalidated lists for their refetch', async () => {
      const { queryClient, listState, poll } = await setup([
        { id: 'inv-a', status: 'running' },
      ]);
      await queryClient.invalidateQueries({
        queryKey: LIST_KEY,
        refetchType: 'none',
      });

      poll();

      expect(listState()?.isInvalidated).toBe(true);
      expect(listState()?.data).toEqual({
        pages: [{ rows: [{ id: 'inv-a', status: 'running' }], limit: 100 }],
        pageParams: [undefined],
      });
    });
  });

  describe('when the server changes', () => {
    const baseUrl = 'https://restate.test';
    const META_KEY = metaQueryKey(baseUrl);
    const HANDLER_KEY = ['/query/v2/invocations/summary', { baseUrl }];

    async function setup() {
      const queryClient = new QueryClient({
        defaultOptions: { queries: { retry: false } },
      });
      await queryClient.fetchQuery({
        queryKey: META_KEY,
        queryFn: async () => ({}),
      });
      const metaQuery = queryClient
        .getQueryCache()
        .find({ queryKey: META_KEY, exact: true });
      if (!metaQuery) throw new Error('Expected meta query');
      const receiveVersion = (
        features: Record<string, boolean>,
        version = '1.8.1',
      ) => queryCacheOnSuccess(queryClient, { version, features }, metaQuery);
      return { queryClient, receiveVersion };
    }

    function observeHandler(
      queryClient: QueryClient,
      queryFn: () => Promise<unknown>,
    ) {
      const observer = new QueryObserver(queryClient, {
        queryKey: HANDLER_KEY,
        queryFn,
      });
      const unsubscribe = observer.subscribe(() => undefined);
      return { observer, unsubscribe };
    }

    it('re-runs query handlers that already failed with the restored flags', async () => {
      const { queryClient, receiveVersion } = await setup();
      receiveVersion({ track_status_gauges: true });
      const queryFn = vi
        .fn()
        .mockRejectedValueOnce(new Error('sys_service_stats not found'))
        .mockResolvedValue({ rows: [] });
      const { observer, unsubscribe } = observeHandler(queryClient, queryFn);
      await vi.waitFor(() =>
        expect(observer.getCurrentResult().status).toBe('error'),
      );

      receiveVersion({});

      await vi.waitFor(() =>
        expect(observer.getCurrentResult().status).toBe('success'),
      );
      expect(queryFn).toHaveBeenCalledTimes(2);
      unsubscribe();
    });

    it('re-runs query handlers that fail after the fresh flags arrive', async () => {
      const { queryClient, receiveVersion } = await setup();
      receiveVersion({ track_status_gauges: true });
      let rejectFirst: (error: Error) => void = () => undefined;
      const queryFn = vi
        .fn()
        .mockImplementationOnce(
          () => new Promise((_, reject) => (rejectFirst = reject)),
        )
        .mockResolvedValue({ rows: [] });
      const { observer, unsubscribe } = observeHandler(queryClient, queryFn);
      await vi.waitFor(() => expect(queryFn).toHaveBeenCalledTimes(1));

      receiveVersion({});
      rejectFirst(new Error('sys_service_stats not found'));

      await vi.waitFor(() =>
        expect(observer.getCurrentResult().status).toBe('success'),
      );
      expect(queryFn).toHaveBeenCalledTimes(2);
      unsubscribe();
    });

    it.each<[string, readonly unknown[]]>([
      ['a plain read', journalKey(baseUrl)],
      ['a handler', HANDLER_KEY],
      ['an object list', ['/query/virtual-objects', {}, { baseUrl }]],
    ])('loads %s again after an upgrade', async (_, queryKey) => {
      const { queryClient, receiveVersion } = await setup();
      receiveVersion({}, '1.8.1');
      const queryFn = vi
        .fn()
        .mockResolvedValueOnce('from 1.8.1')
        .mockResolvedValue('from 1.8.2');
      const observer = new QueryObserver(queryClient, { queryKey, queryFn });
      const unsubscribe = observer.subscribe(() => undefined);
      await vi.waitFor(() =>
        expect(observer.getCurrentResult().data).toBe('from 1.8.1'),
      );

      receiveVersion({}, '1.8.2');

      expect(observer.getCurrentResult().data).toBeUndefined();
      await vi.waitFor(() =>
        expect(observer.getCurrentResult().data).toBe('from 1.8.2'),
      );
      unsubscribe();
    });

    it('keeps the reads of other servers and other data', async () => {
      const { queryClient, receiveVersion } = await setup();
      receiveVersion({}, '1.8.1');
      const others = [
        journalKey('https://other.test'),
        ['/query/v2/invocations/summary', { baseUrl: 'https://other.test' }],
        ['/services', { baseUrl }],
      ];
      others.forEach((key) => queryClient.setQueryData(key, 'kept'));

      receiveVersion({}, '1.8.2');

      expect(others.map((key) => queryClient.getQueryData(key))).toEqual([
        'kept',
        'kept',
        'kept',
      ]);
    });

    it('keeps loaded reads when the version request fails', async () => {
      const queryClient: QueryClient = new QueryClient({
        queryCache: new QueryCache({
          onSuccess: (data, query) =>
            queryCacheOnSuccess(queryClient, data, query),
        }),
      });
      const fallback = { version: '9999999.0.0', features: { vqueues: true } };
      setMetaFallback(fallback);
      const receive = (meta: object) =>
        queryClient.fetchQuery({
          queryKey: META_KEY,
          queryFn: async () => meta,
        });
      await receive({ version: '1.8.1', features: {} });
      queryClient.setQueryData(HANDLER_KEY, 'from 1.8.1');

      await receive(fallback);
      expect(queryClient.getQueryData(HANDLER_KEY)).toBe('from 1.8.1');

      await receive({ version: '1.8.2', features: {} });
      expect(queryClient.getQueryData(HANDLER_KEY)).toBeUndefined();
      setMetaFallback({});
    });

    it('leaves failed queries alone when the flags are unchanged', async () => {
      const { queryClient, receiveVersion } = await setup();
      receiveVersion({ track_status_gauges: true });
      const queryFn = vi.fn().mockRejectedValue(new Error('boom'));
      const { observer, unsubscribe } = observeHandler(queryClient, queryFn);
      await vi.waitFor(() =>
        expect(observer.getCurrentResult().status).toBe('error'),
      );

      receiveVersion({ track_status_gauges: true });

      expect(observer.getCurrentResult().status).toBe('error');
      expect(queryFn).toHaveBeenCalledTimes(1);
      unsubscribe();
    });
  });
});
