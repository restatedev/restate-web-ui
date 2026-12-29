import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { RestateError, UI_ERROR_CODES } from '@restate/util-errors';
import { setQueryClient } from '@restate/util-react-query';
import type { QueryContext } from '@restate/data-access-query';
import { getUiQueryKey, uiQueryOptions } from './uiQuery';

const baseUrl = 'https://restate.test';

describe('uiQueryOptions', () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    setQueryClient(queryClient);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    queryClient.clear();
  });

  function stubServer(answer: (request: Request) => Promise<Response>) {
    vi.stubGlobal('fetch', async (input: Request) => {
      if (input.url.endsWith('/query?name=invocations/get')) {
        return answer(input);
      }
      return Response.json({
        version: '1.8.2',
        features: { vqueues: true },
        rows: [],
      });
    });
  }

  const countRows = {
    key: 'test/count',
    fn: async (context: QueryContext, { table }: { table: string }) => ({
      count: (await context.query(`SELECT 1 FROM ${table}`, 'invocations/get'))
        .rows.length,
      hasVqueues: context.features.has('vqueues'),
      baseUrl: context.baseUrl,
    }),
  };

  it('runs the function with the features of the server', async () => {
    stubServer(async () => Response.json({ rows: [{}, {}] }));

    await expect(
      queryClient.fetchQuery(
        uiQueryOptions(countRows, baseUrl, { table: 't' }),
      ),
    ).resolves.toEqual({ count: 2, hasVqueues: true, baseUrl });
  });

  it('keeps servers and arguments apart in the cache', () => {
    const keys = [
      uiQueryOptions(countRows, baseUrl, { table: 'a' }),
      uiQueryOptions(countRows, baseUrl, { table: 'b' }),
      uiQueryOptions(countRows, 'https://other.test', { table: 'a' }),
    ].map(({ queryKey }) => JSON.stringify(queryKey));

    expect(new Set(keys).size).toBe(3);
    expect(
      getUiQueryKey(uiQueryOptions(countRows, baseUrl, { table: 'a' })),
    ).toBe('test/count');
    expect(getUiQueryKey({ queryKey: ['/query/v2/invocations'] })).toBe(
      undefined,
    );
  });

  it('fails with the error of the server', async () => {
    stubServer(async () =>
      Response.json({ message: 'no such table' }, { status: 400 }),
    );

    const error = await queryClient
      .fetchQuery(uiQueryOptions(countRows, baseUrl, { table: 't' }))
      .catch((error) => error);

    expect(error).toBeInstanceOf(RestateError);
    expect(error).toMatchObject({ message: 'no such table', status: 400 });
  });

  it('reports a bug in the function as a failed query', async () => {
    stubServer(async () => Response.json({ rows: [] }));
    const broken = {
      key: 'test/broken',
      fn: async () => {
        throw new TypeError('x is not a function');
      },
    };

    await expect(
      queryClient.fetchQuery(uiQueryOptions(broken, baseUrl, {})),
    ).rejects.toMatchObject({
      status: 500,
      restateCode: UI_ERROR_CODES.queryFailed,
    });
  });

  it('cancels the SQL when nobody shows the result any more', async () => {
    let sql: Request | undefined;
    stubServer((request) => {
      sql = request;
      return new Promise(() => undefined);
    });
    const unsubscribe = new QueryObserver(
      queryClient,
      uiQueryOptions(countRows, baseUrl, { table: 't' }),
    ).subscribe(() => undefined);
    await vi.waitFor(() => expect(sql).toBeDefined());

    unsubscribe();

    expect(sql?.signal.aborted).toBe(true);
  });
});
