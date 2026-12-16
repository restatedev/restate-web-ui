import { useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useSqlQuery } from '@restate/data-access-admin-api-hooks';
import { recordRun } from './history';
import type { SchemaTable } from './schema';
import {
  mergeColumns,
  selectedColumns,
  trimStatement,
  withRowLimit,
} from './sql';

export type RunMode = 'run' | 'explain';

export interface RunRequest {
  id: number;
  statement: string;
  limit: number | null;
  mode: RunMode;
  offset: number;
}

export type Row = Record<string, unknown>;

export interface RunOutcome {
  request: RunRequest;
  rows: Row[];
  columns: string[];
  hasMore: boolean;
  durationMs: number;
  finishedAt: number;
}

export type RunError = Error & { queryDurationMs?: number };

export interface SqlQueryOptions {
  enabled: boolean;
  gcTime: number;
  refetchOnMount: 'always';
  refetchOnWindowFocus: boolean;
  refetchOnReconnect: boolean;
  retry: boolean;
}

export interface SqlQueryResult {
  refetch: () => Promise<unknown>;
  isFetching: boolean;
  status: 'pending' | 'error' | 'success';
  data?: { rows?: unknown[]; queryDurationMs: number; truncated?: boolean };
  dataUpdatedAt: number;
  errorUpdatedAt: number;
  error: RunError | null;
  queryKey: readonly unknown[];
}

export type SqlQueryHook = (
  sql: string,
  options: SqlQueryOptions,
) => SqlQueryResult;

export interface RunState {
  request: RunRequest | null;
  isRunning: boolean;
  startedAt: number | null;
  outcome?: RunOutcome;
  lastGood?: RunOutcome;
  error: RunError | null;
  isCancelled: boolean;
  cancel: () => void;
}

export const EXPLAIN_PREFIX = 'EXPLAIN ';

export function executedSql(request: RunRequest) {
  const statement = trimStatement(request.statement);
  const { sql } = withRowLimit(statement, request.limit);
  return request.mode === 'explain' ? `${EXPLAIN_PREFIX}${sql}` : sql;
}

function columnsOf(rows: Row[]) {
  const columns: string[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    for (const key of Object.keys(row)) {
      if (!seen.has(key)) {
        seen.add(key);
        columns.push(key);
      }
    }
  }
  return columns;
}

const NO_TABLES: SchemaTable[] = [];

export function useRun(
  request: RunRequest | null,
  tables: SchemaTable[] = NO_TABLES,
  {
    useQuery = useSqlQuery,
    recordHistory = true,
  }: { useQuery?: SqlQueryHook; recordHistory?: boolean } = {},
): RunState {
  const queryClient = useQueryClient();
  const sql = request ? executedSql(request) : '';
  const query = useQuery(sql, {
    enabled: Boolean(sql),
    gcTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false,
  });
  const { refetch, isFetching, status, data, dataUpdatedAt, errorUpdatedAt } =
    query;

  const seen = useRef({ id: request?.id, sql });
  useEffect(() => {
    if (!request) return;
    const previous = seen.current;
    seen.current = { id: request.id, sql };
    if (previous.id !== request.id && previous.sql === sql) {
      void refetch();
    }
  }, [request, sql, refetch]);

  const [startedAt, setStartedAt] = useState<number | null>(null);
  useEffect(() => {
    setStartedAt(isFetching ? Date.now() : null);
  }, [isFetching]);

  const [cancelledId, setCancelledId] = useState<number | null>(null);

  const [resultRequest, setResultRequest] = useState(request);
  if (
    request !== resultRequest &&
    (!request ||
      !resultRequest ||
      executedSql(resultRequest) !== sql ||
      resultRequest.statement !== request.statement)
  ) {
    setResultRequest(request);
  }

  const outcome = useMemo<RunOutcome | undefined>(() => {
    const request = resultRequest;
    if (!request || !data) return undefined;
    const rows = (data.rows ?? []) as Row[];
    const limited =
      request.mode === 'run' &&
      withRowLimit(trimStatement(request.statement), request.limit).limited;
    const hasMore =
      (limited && request.limit !== null && rows.length > request.limit) ||
      Boolean(data.truncated);
    const visible = hasMore ? rows.slice(0, request.limit ?? undefined) : rows;
    return {
      request,
      rows: visible,
      columns:
        request.mode === 'run'
          ? mergeColumns(
              selectedColumns(request.statement, tables),
              columnsOf(visible),
            )
          : columnsOf(visible),
      hasMore,
      durationMs: data.queryDurationMs,
      finishedAt: dataUpdatedAt,
    };
  }, [resultRequest, data, dataUpdatedAt, tables]);

  const [lastGood, setLastGood] = useState<RunOutcome>();
  useEffect(() => {
    if (outcome && !isFetching && status === 'success') {
      setLastGood(outcome);
    }
  }, [outcome, isFetching, status]);

  const recorded = useRef(`${request?.id}:${dataUpdatedAt}:${errorUpdatedAt}`);
  useEffect(() => {
    if (!request || isFetching || status === 'pending') return;
    const key = `${request.id}:${dataUpdatedAt}:${errorUpdatedAt}`;
    if (recorded.current === key) return;
    recorded.current = key;
    if (request.mode !== 'run' || !recordHistory) return;
    const statement = trimStatement(request.statement);
    if (status === 'error') {
      recordRun({
        sql: statement,
        ranAt: Date.now(),
        durationMs: query.error?.queryDurationMs,
        error: query.error?.message,
      });
    } else if (outcome) {
      recordRun({
        sql: statement,
        ranAt: Date.now(),
        durationMs: outcome.durationMs,
        rows: outcome.rows.length,
        hasMore: outcome.hasMore,
      });
    }
  }, [
    request,
    isFetching,
    status,
    dataUpdatedAt,
    errorUpdatedAt,
    outcome,
    query.error,
    recordHistory,
  ]);

  const isRunning = isFetching && Boolean(sql);
  return {
    request,
    isRunning,
    startedAt,
    outcome: status === 'success' ? outcome : undefined,
    lastGood,
    error: status === 'error' && !isRunning ? query.error : null,
    isCancelled:
      request !== null &&
      cancelledId === request.id &&
      !isRunning &&
      status !== 'success' &&
      status !== 'error',
    cancel: () => {
      if (!request) return;
      setCancelledId(request.id);
      void queryClient.cancelQueries({
        queryKey: query.queryKey,
        exact: true,
      });
    },
  };
}
