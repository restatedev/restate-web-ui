import { UnauthorizedError, RestateError } from '@restate/util-errors';
import type { Middleware } from 'openapi-fetch';
import {
  query,
  QUERY_CLIENT,
  QUERY_CLIENT_HEADER,
  QUERY_ORIGIN_HEADER,
  type QueryOrigin,
} from '@restate/data-access-query';
import { client } from './client';
import {
  getQueryContext,
  setAuthHeaders,
  setQueryHeaders,
} from './queryContext';

async function throwIfFailed(response: Response) {
  if (response.ok) {
    return response;
  }
  if (response.status === 401) {
    throw new UnauthorizedError();
  }
  const body:
    | string
    | {
        message: string;
        restate_code?: string | null;
      } = response.headers.get('content-type')?.includes('json')
    ? await response.clone().json()
    : await response.clone().text();
  if (typeof body === 'object' && body) {
    throw new RestateError(
      body.message,
      body.restate_code ?? '',
      undefined,
      undefined,
      response.status,
    );
  }
  throw new RestateError(
    body || 'An unexpected error occurred. Please try again later.',
    undefined,
    undefined,
    undefined,
    response.status,
  );
}

const authMiddleware: Middleware = {
  async onRequest({ request }) {
    const { origin, pathname } = new URL(request.url);
    if (pathname.startsWith('/query/')) {
      const context = await getQueryContext(origin, request.signal);
      return throwIfFailed(await query(request, context));
    }

    setAuthHeaders(request.headers);
    if (pathname === '/query') {
      setQueryHeaders(request.headers);
      request.headers.set(QUERY_CLIENT_HEADER, QUERY_CLIENT);
      if (!request.headers.has(QUERY_ORIGIN_HEADER)) {
        request.headers.set(
          QUERY_ORIGIN_HEADER,
          'built-in' satisfies QueryOrigin,
        );
      }
    }
    return request;
  },
};

const errorMiddleware: Middleware = {
  onResponse: ({ response }) => throwIfFailed(response),
};

client.use(authMiddleware);
client.use(errorMiddleware);
