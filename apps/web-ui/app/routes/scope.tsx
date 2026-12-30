import { type ClientLoaderFunction, Outlet, redirect } from 'react-router';
import { isFeatureEnabled } from '@restate/util-feature-flag';
import { toFilterParams } from '@restate/util-invocation-links';
import {
  getScopeLocation,
  scopedBaseUrl,
  toScopeFilters,
} from '@restate/util-scope';

export const clientLoader: ClientLoaderFunction = ({ request, params }) => {
  if (isFeatureEnabled('FEATURE_SCOPE_SWITCHER')) return null;
  const url = new URL(request.url);
  const baseUrl = scopedBaseUrl('', params['scope']);
  const { pathname, search } = getScopeLocation({
    baseUrl,
    pathname: url.pathname.replace(/^.*?\/scopes\/[^/]+/, baseUrl),
    search: url.search,
  });
  const searchParams = new URLSearchParams(search);
  for (const [key, value] of toFilterParams(toScopeFilters(params['scope']))) {
    searchParams.set(key, value);
  }
  return redirect(`${pathname || '/'}?${searchParams}`);
};

export default function Component() {
  return <Outlet />;
}
