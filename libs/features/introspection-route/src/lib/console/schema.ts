import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  adminApi,
  useAdminBaseUrl,
  useAPIStatus,
} from '@restate/data-access-admin-api';

export interface SchemaColumn {
  name: string;
  type: string;
  description?: string;
}

export interface SchemaTable {
  name: string;
  note?: string;
  columns: SchemaColumn[];
}

const SCHEMA_QUERY = `SELECT table_name, column_name, data_type
FROM information_schema.columns
WHERE table_schema = 'public'
ORDER BY table_name, ordinal_position`;

export const TABLE_NOTES: Record<string, string> = {
  sys_invocation:
    'One row per invocation: target, status, timing and the last error.',
  sys_invocation_status:
    'Stored status of each invocation, without the joined retry columns.',
  sys_invocation_state:
    'Retry state of invocations that are running: attempts, next retry, last failure.',
  sys_journal: 'Journal entries of each invocation. Filter by id.',
  sys_journal_events:
    'Events recorded next to the journal, such as transient errors.',
  sys_service: 'Registered services, their type and settings.',
  sys_deployment:
    'Registered deployments: endpoint, SDK and protocol versions.',
  sys_promise: 'Durable promises of workflows.',
  state: 'Key-value state of Virtual Objects and Workflows.',
  sys_locks: 'Locks held by Virtual Object keys.',
  sys_rules: 'Concurrency rules and their limits.',
  sys_user_limits: 'Usage against each concurrency limit.',
  sys_scheduler: 'Scheduler state per queue: what holds up its first entry.',
  sys_vqueues: 'Entries of each virtual queue.',
  sys_vqueue_meta:
    'One row per virtual queue: counts and average waiting times.',
  sys_vqueue_entry_status:
    'Queue entries with attempts and time spent blocked.',
  sys_service_stats: 'Invocation counts by status, per service and handler.',
  sys_deployment_stats: 'Invocation counts by status, per deployment.',
  sys_virtual_object_stats:
    'Invocation counts by status, per Virtual Object key.',
  sys_scope_stats: 'Invocation counts by status, per scope.',
};

interface SchemaRow {
  table_name?: string;
  column_name?: string;
  data_type?: string;
}

type ColumnNotes = Map<string, Map<string, string>>;

function useColumnNotes() {
  const [notes, setNotes] = useState<ColumnNotes>(() => new Map());
  useEffect(() => {
    let cancelled = false;
    import('../.client/constants').then(({ TABLES }) => {
      if (cancelled) return;
      setNotes(
        new Map(
          TABLES.map((table) => [
            table.name,
            new Map(
              table.columns.map((column) => [column.name, column.description]),
            ),
          ]),
        ),
      );
    });
    return () => {
      cancelled = true;
    };
  }, []);
  return notes;
}

export function useSchema() {
  const enabled = useAPIStatus();
  const baseUrl = useAdminBaseUrl();
  const notes = useColumnNotes();
  const options = adminApi('query', '/query', 'post', {
    baseUrl,
    body: { query: SCHEMA_QUERY },
    parameters: { query: { name: 'console-schema' } },
  });
  const query = useQuery({
    ...options,
    enabled,
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
  });
  const rows = query.data?.rows as SchemaRow[] | undefined;

  const tables = useMemo<SchemaTable[]>(() => {
    const byName = new Map<string, SchemaTable>();
    for (const row of rows ?? []) {
      if (!row.table_name || !row.column_name) continue;
      const table = byName.get(row.table_name) ?? {
        name: row.table_name,
        note: TABLE_NOTES[row.table_name],
        columns: [],
      };
      table.columns.push({
        name: row.column_name,
        type: row.data_type ?? '',
        description: notes.get(row.table_name)?.get(row.column_name),
      });
      byName.set(row.table_name, table);
    }
    return Array.from(byName.values()).sort(
      (a, b) =>
        tableOrder(a.name) - tableOrder(b.name) || a.name.localeCompare(b.name),
    );
  }, [rows, notes]);

  return { tables, isLoading: query.isPending, error: query.error };
}

const FIRST = [
  'sys_invocation',
  'sys_journal',
  'state',
  'sys_service',
  'sys_deployment',
];

function tableOrder(name: string) {
  const index = FIRST.indexOf(name);
  return index === -1 ? FIRST.length : index;
}

export function shortType(type: string) {
  return type
    .replace(/^Timestamp\(\w+(, .*)?\)$/, 'timestamp')
    .replace(/^Utf8(View)?$/, 'text')
    .replace(/^Dictionary\(.*\)$/, 'text')
    .replace(/^U?Int(8|16|32|64)$/, 'int')
    .replace(/^Boolean$/, 'bool')
    .replace(/^LargeUtf8$/, 'text')
    .replace(/^Binary(View)?$/, 'bytes')
    .replace(/^LargeBinary$/, 'bytes')
    .toLowerCase();
}
