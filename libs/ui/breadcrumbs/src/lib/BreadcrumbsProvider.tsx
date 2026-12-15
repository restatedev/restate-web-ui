import {
  createContext,
  PropsWithChildren,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { useLocation, useNavigationType } from 'react-router';
import {
  getListSearch,
  getStoredParents,
  storeListSearch,
  storeParents,
} from './store';
import { computeTrail, resourceListCrumb, restoreParents } from './trail';
import type { Crumb, PageDefinition, TrailCrumb } from './types';

const BreadcrumbsContext = createContext<{
  trail: Crumb[];
  pages: PageDefinition[];
}>({ trail: [], pages: [] });

export function BreadcrumbsProvider({
  pages,
  children,
}: PropsWithChildren<{ pages: PageDefinition[] }>) {
  const location = useLocation();
  const navigationType = useNavigationType();
  function resolve(prevTrail?: Crumb[]) {
    const { pathname, search, key } = location;
    return {
      location,
      pages,
      trail: computeTrail({
        pages,
        pathname,
        search,
        getListSearch,
        prevTrail: prevTrail ?? restoreParents(pages, getStoredParents(key)),
      }),
    };
  }
  const [value, setValue] = useState(() => resolve());
  if (value.location !== location || value.pages !== pages) {
    setValue(resolve(navigationType === 'POP' ? undefined : value.trail));
  }

  useEffect(() => {
    const current = value.trail.at(-1);
    if (current?.kind === 'list') {
      storeListSearch(current.pathname, value.location.search);
    } else {
      storeParents(value.location.key, value.trail);
    }
  }, [value]);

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

export function useResourceListCrumb(): Crumb | undefined {
  const { pages, trail } = useContext(BreadcrumbsContext);
  return useMemo(() => {
    const current = trail.at(-1);
    if (!current) return;
    if (trail[0]?.kind === 'list' && trail[0].resource === current.resource)
      return trail[0];
    return resourceListCrumb(pages, current, getListSearch);
  }, [pages, trail]);
}
