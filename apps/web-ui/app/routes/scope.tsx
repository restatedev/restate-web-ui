import { type ClientLoaderFunction, Outlet, redirect } from 'react-router';
import { isFeatureEnabled } from '@restate/util-feature-flag';
import { toFilterParams } from '@restate/util-invocation-links';
import { toScopeFilters } from '@restate/util-scope';

export const clientLoader: ClientLoaderFunction = ({ request, params }) => {
  if (isFeatureEnabled('FEATURE_SCOPE_SWITCHER')) return null;
  const { pathname, searchParams } = new URL(request.url);
  for (const [key, value] of toFilterParams(toScopeFilters(params['scope']))) {
    searchParams.set(key, value);
  }
  return redirect(
    `${pathname.replace(/^.*?\/scopes\/[^/]+/, '') || '/'}?${searchParams}`,
  );
};

export default function Component() {
  return <Outlet />;
}
