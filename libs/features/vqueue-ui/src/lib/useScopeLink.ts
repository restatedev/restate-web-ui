import { createPath, useLocation } from 'react-router';
import { useRestateContext } from '@restate/features-restate-context';
import { useIsFeatureFlagEnabled } from '@restate/util-feature-flag';
import {
  getScopeLocation,
  isPageOfOneScope,
  isScopeName,
  showsAllScopes,
} from '@restate/util-scope';

export type ScopeLinkFrom = 'list' | 'own-page';

export function useCanPickScope(scope?: string, from?: ScopeLinkFrom) {
  const isEnabled = useIsFeatureFlagEnabled('FEATURE_SCOPE_SWITCHER');
  const { scope: pickedScope } = useRestateContext();
  return Boolean(
    isEnabled && from && scope && scope !== pickedScope && isScopeName(scope),
  );
}

export function useScopeLink(scope: string, from?: ScopeLinkFrom) {
  const { baseUrl } = useRestateContext();
  const { pathname, search } = useLocation();
  if (
    from === 'list' &&
    (isPageOfOneScope(baseUrl, pathname) || showsAllScopes(baseUrl, pathname))
  ) {
    return undefined;
  }
  return createPath(
    getScopeLocation({ baseUrl, pathname, search, scope, keepsPage: true }),
  );
}
