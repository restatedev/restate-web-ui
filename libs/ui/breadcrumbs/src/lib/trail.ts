import { generatePath, matchPath, parsePath, type Params } from 'react-router';
import { stripTransientSearch } from '@restate/util-panel';
import type { Crumb, PageDefinition } from './types';

export const MAX_TRAIL_LENGTH = 20;

export interface ClassifiedPage {
  page: PageDefinition;
  params: Params;
}

export function classify(
  pages: PageDefinition[],
  pathname: string,
): ClassifiedPage | undefined {
  for (const page of pages) {
    const match = matchPath(page.pattern, pathname);
    if (!match) continue;
    const params: Record<string, string | undefined> = {};
    for (const [key, value] of Object.entries(match.params)) {
      try {
        params[key] = value === undefined ? value : decodeURIComponent(value);
      } catch {
        params[key] = value;
      }
    }
    return { page, params };
  }
  return undefined;
}

function createCrumb(
  { page, params }: ClassifiedPage,
  pathname: string,
  search: string,
): Crumb {
  return {
    kind: page.kind,
    resource: page.resource,
    pattern: page.pattern,
    pathname,
    // Crumb hrefs are restored later, so one-shot params (open confirmation
    // dialogs) must not be part of them.
    href: `${pathname}${stripTransientSearch(search)}`,
    label:
      typeof page.label === 'function'
        ? page.label(params, search)
        : page.label,
    icon: page.icon,
    params,
  };
}

function resourceListCrumb(
  pages: PageDefinition[],
  current: Crumb,
  getListSearch?: (pathname: string) => string | undefined,
): Crumb | undefined {
  const list = pages.find(
    (page) => page.kind === 'list' && page.resource === current.resource,
  );
  if (!list) return;
  try {
    const pathname = generatePath(list.pattern, current.params);
    const params = classify([list], pathname)?.params ?? {};
    return createCrumb(
      { page: list, params },
      pathname,
      getListSearch?.(pathname) ?? '',
    );
  } catch {
    return undefined;
  }
}

export function restoreParents(
  pages: PageDefinition[],
  hrefs: string[],
): Crumb[] {
  const parents: Crumb[] = [];
  for (const href of hrefs) {
    const { pathname, search = '' } = parsePath(href);
    if (!pathname || !pathname.startsWith('/') || pathname.startsWith('//'))
      return [];
    const matched = classify(pages, pathname);
    if (!matched) return [];
    parents.push(createCrumb(matched, pathname, search));
  }
  return parents;
}

export function computeTrail({
  pages,
  pathname,
  search = '',
  getListSearch,
  prevTrail = [],
}: {
  pages: PageDefinition[];
  pathname: string;
  search?: string;
  getListSearch?: (pathname: string) => string | undefined;
  prevTrail?: Crumb[];
}): Crumb[] {
  const matched = classify(pages, pathname);
  if (!matched) {
    return [];
  }
  if (matched.page.kind === 'list') {
    return [createCrumb(matched, pathname.replace(/\/+$/, '') || '/', search)];
  }
  const current = createCrumb(matched, pathname, search);
  const root = prevTrail[0];
  const sameContext =
    root &&
    (root.kind !== 'list' ||
      Object.entries(root.params).every(
        ([key, value]) => current.params[key] === value,
      ));
  if (sameContext && pages.some((page) => page.pattern === root.pattern)) {
    const parents = prevTrail.filter(
      (crumb) =>
        !pages.find((page) => page.pattern === crumb.pattern)?.currentOnly,
    );
    const cycle = parents.findIndex((crumb) => crumb.pathname === pathname);
    if (cycle >= 0) return [...parents.slice(0, cycle), current];
    if (parents.length >= MAX_TRAIL_LENGTH) {
      parents.splice(1, parents.length - MAX_TRAIL_LENGTH + 1);
    }
    if (parents.length) return [...parents, current];
  }
  const list = resourceListCrumb(pages, current, getListSearch);
  return list ? [list, current] : [current];
}
