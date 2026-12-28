import { Route, type RouteMap } from '@remix-run/fetch-router/routes';
import ky from 'ky';
import { UnauthorizedError } from '@restate/util-errors';
import { describe, expect, it, vi } from 'vitest';
import { getState } from './handlers/index.js';
import { createTestContext } from './handlers/invocationsV2/tests/testUtils.js';
import { query, routes } from './query.js';

vi.mock('./handlers/index.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./handlers/index.js')>();
  const { isVqueueEntryStage } = actual;
  const echo = (handler: string) =>
    vi.fn((...args: unknown[]) => Response.json({ handler, args }));
  return {
    ...Object.fromEntries(
      Object.entries(actual).map(([name, value]) => [
        name,
        typeof value === 'function' ? echo(name) : value,
      ]),
    ),
    isVqueueEntryStage,
  };
});

const e = encodeURIComponent;

async function send(path: string, init?: RequestInit) {
  const response = await query(
    new Request(`http://localhost/query${path}`, init),
    createTestContext(),
  );
  return { status: response.status, ...(await response.json()) };
}

describe('query routes with keys', () => {
  it.each([
    [
      'a Virtual Object lock',
      `/virtual-objects/Cart/instances/${e('v1.2.3')}/lock`,
      'getVirtualObjectLock',
      ['Cart', 'v1.2.3', null],
    ],
    [
      'a workflow run',
      `/workflows/SignupWorkflow/runs/${e('grace@example.com')}`,
      'getWorkflowRun',
      ['SignupWorkflow', 'grace@example.com', null],
    ],
    [
      'workflow run stats',
      `/workflows/SignupWorkflow/runs/${e('grace@example.com')}/stats`,
      'getWorkflowRunStats',
      ['SignupWorkflow', 'grace@example.com', null, null],
    ],
    [
      'state',
      `/services/Cart/keys/${e('a.b')}/state`,
      'getState',
      ['Cart', 'a.b', null, []],
    ],
    [
      'scoped state',
      `/services/Cart/scopes/${e('tenant.eu')}/keys/${e('a.b')}/state`,
      'getState',
      ['Cart', 'a.b', 'tenant.eu', []],
    ],
  ])('matches %s whose key contains dots', async (_, path, handler, args) => {
    expect(await send(path)).toEqual({ status: 200, handler, args });
  });

  it('keeps the body of a POST to a key route', async () => {
    expect(
      await send(`/services/Cart/keys/${e('a.b')}/state/entries`, {
        method: 'POST',
        body: JSON.stringify({ keys: ['items'] }),
      }),
    ).toEqual({
      status: 200,
      handler: 'listStateEntries',
      args: ['Cart', 'a.b', { keys: ['items'] }],
    });
  });

  it('opens a workflow run whose ID matches a sibling route', async () => {
    expect(await send('/workflows/SignupWorkflow/runs/stats')).toEqual({
      status: 200,
      handler: 'getWorkflowRun',
      args: ['SignupWorkflow', 'stats', null],
    });
  });

  it('keeps an encoded slash inside the key', async () => {
    expect(
      await send(`/virtual-objects/Cart/instances/${e('x/lock')}/stats`),
    ).toEqual({
      status: 200,
      handler: 'getVirtualObjectStats',
      args: ['Cart', 'x/lock', null],
    });
  });
});

describe('query routes with names', () => {
  const dotlessParams: Record<string, string> = {
    invocationId: 'inv_1',
    entryIndex: '1',
    vqueueId: 'vq_1',
  };

  const listRoutes = (map: RouteMap): Route[] =>
    Object.values(map).flatMap((entry) =>
      entry instanceof Route ? entry : listRoutes(entry),
    );

  for (const { method, pattern } of listRoutes(routes)) {
    const path = pattern.source.replace(
      /[:*](\w+)/g,
      (_, param: string) => dotlessParams[param] ?? `${param}.v1`,
    );
    const names = path.match(/\w+\.v1/g);
    if (!names) continue;

    it(`${method} ${pattern.source} accepts names with dots`, async () => {
      const response = await query(
        new Request(`http://localhost${path}`, {
          method,
          ...(method === 'POST' && { body: '{}' }),
        }),
        createTestContext(),
      );
      expect(response.status).toBe(200);
      const { args } = await response.json();
      expect(args).toEqual(expect.arrayContaining(names));
    });
  }
});

describe('query errors', () => {
  it.each([
    [
      'a text body without a content type',
      () =>
        new Response(new TextEncoder().encode('Malformed environment id'), {
          status: 400,
        }),
      'Malformed environment id',
    ],
    [
      'a JSON body',
      () => Response.json({ message: 'table not found' }, { status: 404 }),
      'table not found',
    ],
  ])(
    'reports the status and message of a server error with %s',
    async (_, createResponse, message) => {
      const response = createResponse();
      vi.mocked(getState).mockImplementationOnce(() =>
        ky('http://localhost:9070/query', {
          fetch: async () => response,
          retry: 0,
        }).json<Response>(),
      );

      await expect(send(`/services/Cart/keys/a/state`)).rejects.toMatchObject({
        status: response.status,
        message,
      });
    },
  );

  it('reports a missing sign-in as one', async () => {
    vi.mocked(getState).mockImplementationOnce(() =>
      ky('http://localhost:9070/query', {
        fetch: async () => new Response(null, { status: 401 }),
        retry: 0,
      }).json<Response>(),
    );

    await expect(send(`/services/Cart/keys/a/state`)).rejects.toBeInstanceOf(
      UnauthorizedError,
    );
  });

  it('says so when a server error has no message', async () => {
    vi.mocked(getState).mockImplementationOnce(() =>
      ky('http://localhost:9070/query', {
        fetch: async () =>
          new Response(null, {
            status: 400,
            headers: { 'content-length': '0' },
          }),
        retry: 0,
      }).json<Response>(),
    );

    await expect(send(`/services/Cart/keys/a/state`)).rejects.toMatchObject({
      status: 400,
      message:
        'The server sent no error message: GET http://localhost:9070/query',
    });
  });

  it('says so when an empty error body has no content length', async () => {
    vi.mocked(getState).mockImplementationOnce(() =>
      ky('http://localhost:9070/query', {
        fetch: async () => new Response(null, { status: 502 }),
        retry: 0,
      }).json<Response>(),
    );

    await expect(send(`/services/Cart/keys/a/state`)).rejects.toMatchObject({
      status: 502,
      message:
        'The server sent no error message: GET http://localhost:9070/query',
    });
  });

  it('says so when the error message cannot be read', async () => {
    vi.mocked(getState).mockImplementationOnce(() =>
      ky('http://localhost:9070/query', {
        fetch: async () =>
          new Response('<html>Bad gateway</html>', {
            status: 502,
            headers: { 'content-type': 'application/json' },
          }),
        retry: 0,
      }).json<Response>(),
    );

    await expect(send(`/services/Cart/keys/a/state`)).rejects.toMatchObject({
      status: 502,
      message:
        'Could not read the error message in the response: GET http://localhost:9070/query',
    });
  });

  it('keeps the Restate error code of a server error', async () => {
    vi.mocked(getState).mockImplementationOnce(() =>
      ky('http://localhost:9070/query', {
        fetch: async () =>
          Response.json(
            {
              message: 'Cannot reach the deployment',
              restate_code: 'META0003',
            },
            { status: 400 },
          ),
        retry: 0,
      }).json<Response>(),
    );

    await expect(send(`/services/Cart/keys/a/state`)).rejects.toMatchObject({
      status: 400,
      message: 'Cannot reach the deployment',
      restate_code: 'META0003',
    });
  });

  it.each([
    [
      'a timeout',
      () =>
        ky('http://localhost:9070/query', {
          fetch: () => new Promise<Response>(() => undefined),
          timeout: 1,
          retry: 0,
        }).json<Response>(),
      504,
      'UI0006',
    ],
    [
      'a network failure',
      () =>
        ky('http://localhost:9070/query', {
          fetch: async () => {
            throw new TypeError('Failed to fetch');
          },
          retry: 0,
        }).json<Response>(),
      500,
      'UI0005',
    ],
    [
      'a failing handler',
      async (): Promise<Response> => {
        throw new Error('Cannot read the rows');
      },
      500,
      'UI0007',
    ],
  ])(
    'marks %s with a UI error code, since no server answered',
    async (_, handler, status, code) => {
      vi.mocked(getState).mockImplementationOnce(handler);

      await expect(send(`/services/Cart/keys/a/state`)).rejects.toMatchObject({
        status,
        restate_code: code,
      });
    },
  );
});
