import { getAuthToken } from '@restate/util-api-config';
import { getQueryEngine, isFeatureEnabled } from '@restate/util-feature-flag';
import { getQueryClient } from '@restate/util-react-query';
import {
  createQueryContext,
  QUERY_ENGINE_HEADER,
  QUERY_LEVEL_HEADER,
  withUiFeatures,
} from '@restate/data-access-query';
import { getEnabledFeatures, metaQueryOptions, resolveBaseUrl } from './meta';
import { getEnabledUiFeatures } from './uiFeatures';

export function setAuthHeaders(headers: Headers) {
  const token = getAuthToken();
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
}

export function setQueryHeaders(headers: Headers) {
  if (isFeatureEnabled('FEATURE_OPERATOR_QUERY_LEVEL')) {
    headers.set(QUERY_LEVEL_HEADER, 'operator');
  }
  const queryEngine = getQueryEngine();
  if (queryEngine && !headers.has(QUERY_ENGINE_HEADER)) {
    headers.set(QUERY_ENGINE_HEADER, queryEngine);
  }
}

// `ensureQueryData` doubles as the per-baseUrl readiness gate: the first read
// for a never-seen env waits for `/version` to land.
export async function getQueryContext(baseUrl: string, signal?: AbortSignal) {
  const meta = await getQueryClient().ensureQueryData(
    metaQueryOptions(baseUrl),
  );
  const features = new Set(getEnabledFeatures(meta, getQueryEngine()));
  const headers = new Headers();
  setAuthHeaders(headers);
  setQueryHeaders(headers);
  return createQueryContext(
    resolveBaseUrl(baseUrl),
    headers,
    withUiFeatures(features, getEnabledUiFeatures(features, isFeatureEnabled)),
    signal,
  );
}
