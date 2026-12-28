import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { PropsWithChildren } from 'react';
import {
  AdminBaseURLProvider,
  APIStatusProvider,
} from '@restate/data-access-admin-api';
import { setQueryClient } from '@restate/util-react-query';
import { useRun, type RunRequest } from './run';

const request: RunRequest = {
  id: 1,
  statement: 'SELECT 1 AS one',
  limit: null,
  mode: 'run',
  offset: 0,
};

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

it('does not run the statement again when the server becomes healthy again', async () => {
  const fetchSql = vi.fn(async () => Response.json({ rows: [{ one: 1 }] }));
  vi.stubGlobal('fetch', fetchSql);
  const client = new QueryClient();
  setQueryClient(client);
  let isHealthy = true;
  const { result, rerender } = renderHook(() => useRun(request), {
    wrapper: ({ children }: PropsWithChildren) => (
      <QueryClientProvider client={client}>
        <AdminBaseURLProvider baseUrl="https://restate.test">
          <APIStatusProvider enabled={isHealthy}>{children}</APIStatusProvider>
        </AdminBaseURLProvider>
      </QueryClientProvider>
    ),
  });
  await waitFor(() => expect(result.current.outcome?.rows).toHaveLength(1));

  isHealthy = false;
  rerender();
  isHealthy = true;
  rerender();

  expect(result.current.isRunning).toBe(false);
  expect(fetchSql).toHaveBeenCalledTimes(1);
});
