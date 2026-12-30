import { createPath, useLocation } from 'react-router';
import { useRestateContext } from '@restate/features-restate-context';
import { getScopeLocation } from '@restate/util-scope';

export function useScopeHref() {
  const { baseUrl } = useRestateContext();
  const { pathname, search } = useLocation();

  return (scope?: string) =>
    createPath(getScopeLocation({ baseUrl, pathname, search, scope }));
}
