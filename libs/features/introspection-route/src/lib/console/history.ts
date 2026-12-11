import {
  formatMilliseconds,
  formatNumber,
  formatPlurals,
  formatRoundedDuration,
} from '@restate/util-intl';
import { useSyncExternalStore } from 'react';
import {
  cleanViewName,
  MAX_SAVED_VIEW_NAME_LENGTH,
} from '@restate/ui-saved-views';
import { predefinedQueries } from '../predefinedQueries';
import { addQueryToHistory, getQueryHistory } from '../queryHistory';
import { toSingleLine, trimStatement } from './sql';

const STORAGE_KEY = 'restate.introspection.runs';
const MAX_RECENT = 40;

export interface RunEntry {
  id: string;
  sql: string;
  ranAt: number;
  durationMs?: number;
  rows?: number;
  hasMore?: boolean;
  error?: string;
  saved?: boolean;
  name?: string;
}

const EMPTY: RunEntry[] = [];

function read(): RunEntry[] {
  if (typeof localStorage === 'undefined') return EMPTY;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw === null) {
      return getQueryHistory().map((sql, index) => ({
        id: `seed-${index}`,
        sql,
        ranAt: 0,
      }));
    }
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.filter(isRunEntry) : EMPTY;
  } catch {
    return EMPTY;
  }
}

function isRunEntry(value: unknown): value is RunEntry {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as RunEntry).id === 'string' &&
    typeof (value as RunEntry).sql === 'string'
  );
}

let snapshot: RunEntry[] = read();

function latest() {
  snapshot = read();
  return snapshot;
}
const listeners = new Set<VoidFunction>();

function write(entries: RunEntry[]) {
  snapshot = entries;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
  } catch {
    return;
  } finally {
    listeners.forEach((listener) => listener());
  }
}

function onStorage(event: StorageEvent) {
  if (event.key !== STORAGE_KEY) return;
  latest();
  listeners.forEach((listener) => listener());
}

function subscribe(listener: VoidFunction) {
  if (listeners.size === 0) window.addEventListener('storage', onStorage);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      window.removeEventListener('storage', onStorage);
    }
  };
}

export function useRunHistory() {
  return useSyncExternalStore(
    subscribe,
    () => snapshot,
    () => EMPTY,
  );
}

export function recordRun(entry: Omit<RunEntry, 'id' | 'saved'>) {
  const entries = latest();
  const key = toSingleLine(entry.sql);
  if (!key) return;
  const existing = entries.find((item) => toSingleLine(item.sql) === key);
  const next: RunEntry = {
    ...entry,
    id: existing?.id ?? newId(),
    saved: existing?.saved,
    name: existing?.name,
  };
  const rest = entries.filter((item) => item !== existing);
  const saved = rest.filter((item) => item.saved);
  const recent = rest.filter((item) => !item.saved);
  write(
    next.saved
      ? [next, ...saved, ...recent]
      : [next, ...saved, ...recent].slice(0, saved.length + MAX_RECENT),
  );
  if (!entry.error) {
    addQueryToHistory(entry.sql);
  }
}

function newId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

export function findSaved(entries: readonly RunEntry[], sql: string) {
  const key = toSingleLine(trimStatement(sql));
  if (!key) return undefined;
  return entries.find((item) => item.saved && toSingleLine(item.sql) === key);
}

export function savedName(entry: RunEntry) {
  return entry.name || suggestQueryName(entry.sql);
}

export function saveQuery(sql: string, name: string) {
  const entries = latest();
  const statement = trimStatement(sql);
  const key = toSingleLine(statement);
  if (!key) return;
  const existing = entries.find((item) => toSingleLine(item.sql) === key);
  const next: RunEntry = existing
    ? { ...existing, saved: true, name: cleanViewName(name) }
    : {
        id: newId(),
        sql: statement,
        ranAt: 0,
        saved: true,
        name: cleanViewName(name),
      };
  write([next, ...entries.filter((item) => item !== existing)]);
}

export function renameQuery(id: string, name: string) {
  const entries = latest();
  write(
    entries.map((item) =>
      item.id === id ? { ...item, name: cleanViewName(name) } : item,
    ),
  );
}

export function unsaveQuery(id: string) {
  const entries = latest();
  write(
    entries.map((item) =>
      item.id === id ? { ...item, saved: false, name: undefined } : item,
    ),
  );
}

export function suggestQueryName(sql: string) {
  const line = toSingleLine(trimStatement(sql));
  const example = predefinedQueries.find(
    (query) => toSingleLine(trimStatement(query.query)) === line,
  );
  if (example) return example.title;
  const table = /\bfrom\s+([\w.]+)/i.exec(line)?.[1];
  const filter = /\bwhere\s+(.+?)(?:\s+(?:group|order|limit|having)\s|$)/i.exec(
    line,
  )?.[1];
  const name = table ? (filter ? `${table} where ${filter}` : table) : line;
  return name.length > MAX_SAVED_VIEW_NAME_LENGTH
    ? `${name.slice(0, MAX_SAVED_VIEW_NAME_LENGTH - 1)}…`
    : name;
}

export function clearRecentRuns() {
  write(latest().filter((item) => item.saved));
}

export function runMeta(entry: RunEntry) {
  const parts: string[] = [];
  if (entry.error) parts.push('Failed');
  else if (entry.rows !== undefined) {
    parts.push(
      `${formatNumber(entry.rows)}${entry.hasMore ? '+' : ''} ${formatPlurals(entry.rows, { one: 'row', other: 'rows' })}`,
    );
  }
  if (entry.durationMs !== undefined) {
    parts.push(formatMilliseconds(entry.durationMs));
  }
  if (entry.ranAt > 0) {
    const ago = Date.now() - entry.ranAt;
    parts.push(
      ago < 60_000
        ? 'just now'
        : `${formatRoundedDuration(ago, { relative: true })} ago`,
    );
  }
  return parts.join(' · ');
}
