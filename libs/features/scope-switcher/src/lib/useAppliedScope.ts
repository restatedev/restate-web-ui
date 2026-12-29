import { useLocation } from 'react-router';
import { useRestateContext } from '@restate/features-restate-context';
import { showsAllScopes } from '@restate/util-scope';

export function useAppliedScope() {
  const { scope, baseUrl } = useRestateContext();
  const { pathname } = useLocation();
  return scope && !showsAllScopes(baseUrl, pathname) ? scope : undefined;
}
