import { UnauthorizedError, RestateError } from '@restate/util-errors';
import { getQueryClient } from '@restate/util-react-query';
import { getAuthToken } from '@restate/util-api-config';
import { getQueryEngine, isFeatureEnabled } from '@restate/util-feature-flag';
import type { Middleware } from 'openapi-fetch';
import {
  QUERY_CLIENT,
  QUERY_CLIENT_HEADER,
  QUERY_ENGINE_HEADER,
  QUERY_LEVEL_HEADER,
  QUERY_ORIGIN_HEADER,
  RESTATE_FEATURES_HEADER,
  UI_FEATURES_HEADER,
  type QueryOrigin,
} from '@restate/data-access-query';
import { client } from './client';
import { getEnabledFeatures, metaQueryOptions } from './meta';
import { getEnabledUiFeatures } from './uiFeatures';

const authMiddleware: Middleware = {
  async onRequest({ request }) {
    const token = getAuthToken();
    if (token) {
      request.headers.set('Authorization', `Bearer ${token}`);
    }

    const url = new URL(request.url);
    const isQuery = url.pathname === '/query';
    const isQueryHandler = url.pathname.startsWith('/query/');
    if (
      isFeatureEnabled('FEATURE_OPERATOR_QUERY_LEVEL') &&
      (isQuery || isQueryHandler)
    ) {
      request.headers.set(QUERY_LEVEL_HEADER, 'operator');
    }
    const queryEngine =
      isQuery || isQueryHandler ? getQueryEngine() : undefined;
    if (queryEngine && !request.headers.has(QUERY_ENGINE_HEADER)) {
      request.headers.set(QUERY_ENGINE_HEADER, queryEngine);
    }

    if (isQuery) {
      request.headers.set(QUERY_CLIENT_HEADER, QUERY_CLIENT);
      if (!request.headers.has(QUERY_ORIGIN_HEADER)) {
        request.headers.set(
          QUERY_ORIGIN_HEADER,
          'built-in' satisfies QueryOrigin,
        );
      }
    }

    // Meta headers are read by the in-browser `/query/*` handler only
    // (the real admin server ignores them). `ensureQueryData` doubles
    // as the per-baseUrl readiness gate — the first `/query/*` for a
    // never-seen env waits for `/version` to land.
    if (isQueryHandler) {
      const baseUrl = `${url.protocol}//${url.host}`;
      const meta = await getQueryClient().ensureQueryData(
        metaQueryOptions(baseUrl),
      );
      const enabled = getEnabledFeatures(meta, queryEngine);
      if (enabled.length > 0) {
        request.headers.set(RESTATE_FEATURES_HEADER, enabled.join(','));
      }
      const uiFeatures = getEnabledUiFeatures(
        new Set(enabled),
        isFeatureEnabled,
      );
      if (uiFeatures.length > 0) {
        request.headers.set(UI_FEATURES_HEADER, uiFeatures.join(','));
      }
    }
    return request;
  },
};

const errorMiddleware: Middleware = {
  async onResponse({ response }) {
    if (!response.ok) {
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
    return response;
  },
};

client.use(authMiddleware);
client.use(errorMiddleware);
