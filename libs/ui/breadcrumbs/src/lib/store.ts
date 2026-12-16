import { stripTransientSearch } from '@restate/util-panel';
import type { Crumb } from './types';

const LISTS = 'restate.breadcrumbs.lists';
const PARENTS = 'restate.breadcrumbs.parents';
const MAX_ENTRIES = 50;

function listKey(pathname: string) {
  return pathname.replace(/\/+$/, '') || '/';
}

function load(storageKey: string): Record<string, unknown> {
  if (typeof window === 'undefined') {
    return {};
  }
  try {
    const parsed: unknown = JSON.parse(
      window.sessionStorage.getItem(storageKey) ?? '{}',
    );
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function store(storageKey: string, key: string, value: string | string[]) {
  if (typeof window === 'undefined') return;
  const entries = load(storageKey);
  if (entries[key] === value) return;
  delete entries[key];
  entries[key] = value;
  const keys = Object.keys(entries);
  for (const oldest of keys.slice(0, Math.max(0, keys.length - MAX_ENTRIES))) {
    delete entries[oldest];
  }
  try {
    window.sessionStorage.setItem(storageKey, JSON.stringify(entries));
  } catch {
    return;
  }
}

export function getListSearch(pathname: string): string | undefined {
  const search = load(LISTS)[listKey(pathname)];
  return typeof search === 'string' ? search : undefined;
}

export function storeListSearch(pathname: string, search: string) {
  store(LISTS, listKey(pathname), stripTransientSearch(search));
}

export function getStoredParents(locationKey: string): string[] {
  const hrefs = load(PARENTS)[locationKey];
  return Array.isArray(hrefs) && hrefs.every((href) => typeof href === 'string')
    ? hrefs
    : [];
}

export function storeParents(locationKey: string, trail: Crumb[]) {
  if (locationKey === 'default' || trail.length < 2) return;
  store(
    PARENTS,
    locationKey,
    trail.slice(0, -1).map((crumb) => crumb.href),
  );
}
