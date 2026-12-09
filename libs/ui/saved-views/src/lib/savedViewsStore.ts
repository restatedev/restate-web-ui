import { useCallback, useSyncExternalStore } from 'react';

export interface SavedView {
  id: string;
  name: string;
  value: string;
  createdAt: number;
  isDefault?: boolean;
}

export const MAX_SAVED_VIEWS = 50;
export const MAX_SAVED_VIEW_NAME_LENGTH = 60;

type Store = Record<string, SavedView[]>;

const NO_VIEWS: SavedView[] = [];
const cache = new Map<string, { raw: string | null; store: Store }>();
const listeners = new Set<() => void>();

function isSavedView(value: unknown): value is SavedView {
  if (!value || typeof value !== 'object') return false;
  const view = value as Partial<SavedView>;
  return (
    typeof view.id === 'string' &&
    typeof view.name === 'string' &&
    typeof view.value === 'string' &&
    typeof view.createdAt === 'number' &&
    (view.isDefault === undefined || typeof view.isDefault === 'boolean')
  );
}

function parseStore(raw: string | null): Store {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {};
    }
    const store: Store = {};
    for (const [scope, views] of Object.entries(parsed)) {
      if (Array.isArray(views)) store[scope] = views.filter(isSavedView);
    }
    return store;
  } catch {
    return {};
  }
}

function readStore(key: string): Store {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(key);
  } catch {
    raw = null;
  }
  const cached = cache.get(key);
  if (cached && cached.raw === raw) return cached.store;
  const store = parseStore(raw);
  cache.set(key, { raw, store });
  return store;
}

function writeScope(key: string, scope: string, views: SavedView[]) {
  try {
    localStorage.setItem(
      key,
      JSON.stringify({ ...readStore(key), [scope]: views }),
    );
  } catch {
    return false;
  }
  listeners.forEach((listener) => listener());
  return true;
}

export function cleanViewName(name: string) {
  return name.trim().slice(0, MAX_SAVED_VIEW_NAME_LENGTH);
}

function newViewId() {
  const uuid = globalThis.crypto?.randomUUID?.();
  return (uuid ?? Math.random().toString(36).slice(2))
    .replace(/-/g, '')
    .slice(0, 8);
}

export function listSavedViews(key: string, scope: string): SavedView[] {
  return readStore(key)[scope] ?? NO_VIEWS;
}

export function subscribeSavedViews(listener: () => void) {
  listeners.add(listener);
  const onStorage = () => listener();
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
}

export function createSavedView(
  key: string,
  scope: string,
  name: string,
  value: string,
): SavedView | undefined {
  const views = listSavedViews(key, scope);
  const trimmed = cleanViewName(name);
  if (!trimmed || views.length >= MAX_SAVED_VIEWS) return undefined;
  const view = { id: newViewId(), name: trimmed, value, createdAt: Date.now() };
  return writeScope(key, scope, [...views, view]) ? view : undefined;
}

export function updateSavedView(
  key: string,
  scope: string,
  id: string,
  patch: Partial<Pick<SavedView, 'name' | 'value'>>,
) {
  const name = patch.name === undefined ? undefined : cleanViewName(patch.name);
  if (name === '') return false;
  return writeScope(
    key,
    scope,
    listSavedViews(key, scope).map((view) =>
      view.id === id
        ? { ...view, ...patch, ...(name !== undefined && { name }) }
        : view,
    ),
  );
}

export function deleteSavedView(key: string, scope: string, id: string) {
  return writeScope(
    key,
    scope,
    listSavedViews(key, scope).filter((view) => view.id !== id),
  );
}

export function moveSavedViews(
  key: string,
  scope: string,
  ids: string[],
  targetId: string,
  position: 'before' | 'after',
) {
  const views = listSavedViews(key, scope);
  const moving = views.filter((view) => ids.includes(view.id));
  const rest = views.filter((view) => !ids.includes(view.id));
  const index = rest.findIndex((view) => view.id === targetId);
  if (moving.length === 0 || index < 0) return false;
  const at = position === 'before' ? index : index + 1;
  return writeScope(key, scope, [
    ...rest.slice(0, at),
    ...moving,
    ...rest.slice(at),
  ]);
}

export function setDefaultSavedView(
  key: string,
  scope: string,
  id: string | undefined,
) {
  return writeScope(
    key,
    scope,
    listSavedViews(key, scope).map((view) => ({
      ...view,
      isDefault: view.id === id || undefined,
    })),
  );
}

export function getDefaultSavedView(key: string, scope: string) {
  return listSavedViews(key, scope).find((view) => view.isDefault);
}

export function useSavedViews(key: string, scope: string) {
  const views = useSyncExternalStore(
    subscribeSavedViews,
    () => listSavedViews(key, scope),
    () => NO_VIEWS,
  );
  const create = useCallback(
    (name: string, value: string) => createSavedView(key, scope, name, value),
    [key, scope],
  );
  const update = useCallback(
    (id: string, patch: Partial<Pick<SavedView, 'name' | 'value'>>) =>
      updateSavedView(key, scope, id, patch),
    [key, scope],
  );
  const remove = useCallback(
    (id: string) => deleteSavedView(key, scope, id),
    [key, scope],
  );
  const move = useCallback(
    (ids: string[], targetId: string, position: 'before' | 'after') =>
      moveSavedViews(key, scope, ids, targetId, position),
    [key, scope],
  );
  const setDefault = useCallback(
    (id: string | undefined) => setDefaultSavedView(key, scope, id),
    [key, scope],
  );
  return { views, create, update, remove, move, setDefault };
}
