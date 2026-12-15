import {
  createContext,
  PropsWithChildren,
  useContext,
  useEffect,
  useMemo,
} from 'react';
import { useLocation } from 'react-router';
import { getListSearch, storeListSearch } from './store';
import { computeTrail } from './trail';
import type { Crumb, PageDefinition, TrailCrumb } from './types';

const BreadcrumbsContext = createContext<{
  trail: Crumb[];
  pages: PageDefinition[];
}>({ trail: [], pages: [] });

export function BreadcrumbsProvider({
  pages,
  children,
}: PropsWithChildren<{ pages: PageDefinition[] }>) {
  const { pathname, search } = useLocation();
  const value = useMemo(
    () => ({
      pages,
      trail: computeTrail({ pages, pathname, search, getListSearch }),
    }),
    [pages, pathname, search],
  );
  const current = value.trail.at(-1);

  useEffect(() => {
    if (current?.kind === 'list') {
      storeListSearch(current.pathname, search);
    }
  }, [current, search]);

  return (
    <BreadcrumbsContext.Provider value={value}>
      {children}
    </BreadcrumbsContext.Provider>
  );
}

export function useBreadcrumbs(): TrailCrumb[] {
  const { trail } = useContext(BreadcrumbsContext);
  return useMemo(
    () =>
      trail.map((crumb, index) => ({
        ...crumb,
        isCurrent: index === trail.length - 1,
      })),
    [trail],
  );
}

export function useBreadcrumbPages(): PageDefinition[] {
  return useContext(BreadcrumbsContext).pages;
}
