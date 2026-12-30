import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import type { ConsoleEditorHandle, EditorMark } from './editorTypes';
import { parseSqlError, type SqlFix, type SqlProblem } from './errors';
import {
  DEFAULT_LIMIT,
  limitParam,
  parseLimit,
  type RowLimit,
} from './RunControls';
import { EXPLAIN_PREFIX, useRun, type RunMode, type RunRequest } from './run';
import type { SchemaTable } from './schema';
import { splitStatements, trimStatement } from './sql';

const DRAFT_KEY = 'restate.introspection.draft';
export const QUERY_PARAM = 'query';
export const LIMIT_PARAM = 'limit';

function readDraft() {
  if (typeof localStorage === 'undefined') return '';
  try {
    return localStorage.getItem(DRAFT_KEY) ?? '';
  } catch {
    return '';
  }
}

export function saveDraft(value: string) {
  try {
    localStorage.setItem(DRAFT_KEY, value);
  } catch {
    return;
  }
}

export function useProblem(
  error: Error | null,
  request: RunRequest | null,
  tables: SchemaTable[],
) {
  const problem = useMemo<SqlProblem | undefined>(() => {
    if (!error || !request) return undefined;
    return parseSqlError(error.message, trimStatement(request.statement), {
      tables: tables.map((table) => table.name),
      prefixLength: request.mode === 'explain' ? EXPLAIN_PREFIX.length : 0,
    });
  }, [error, request, tables]);

  const mark = useMemo<EditorMark | undefined>(() => {
    if (!problem || problem.start === undefined || !request) return undefined;
    return {
      start: request.offset + problem.start,
      end: request.offset + (problem.end ?? problem.start + 1),
      message: problem.message,
    };
  }, [problem, request]);

  return { problem, mark };
}

export function useConsoleSession({
  tables,
  syncUrl = true,
  fresh = false,
  onUrlQuery,
}: {
  tables: SchemaTable[];
  syncUrl?: boolean;
  fresh?: boolean;
  onUrlQuery?: (query: string) => void;
}) {
  const [searchParams, setSearchParams] = useSearchParams();
  const [initial] = useState(() => {
    const statement = searchParams.get(QUERY_PARAM) ?? '';
    const limit = parseLimit(searchParams.get(LIMIT_PARAM));
    const first = splitStatements(statement)[0];
    if (fresh) saveDraft('');
    return {
      value: statement || (fresh ? '' : readDraft()),
      limit,
      request: first
        ? ({
            id: 1,
            statement: first.text,
            limit,
            mode: 'run',
            offset: first.start,
          } satisfies RunRequest)
        : null,
    };
  });
  const editorRef = useRef<ConsoleEditorHandle | null>(null);
  const [isEditorReady, setIsEditorReady] = useState(false);
  const waiting = useRef<(() => void)[]>([]);
  const nextId = useRef(initial.request?.id ?? 0);
  const [limit, setLimit] = useState<RowLimit>(initial.limit);
  const [request, setRequest] = useState<RunRequest | null>(initial.request);
  const run = useRun(request, tables);
  const { problem, mark } = useProblem(run.error, request, tables);

  useEffect(() => {
    if (isEditorReady) waiting.current.splice(0).forEach((action) => action());
  }, [isEditorReady]);
  const onEditorReady = useCallback(() => setIsEditorReady(true), []);
  const whenEditorReady = useCallback((action: () => void) => {
    if (editorRef.current) action();
    else waiting.current.push(action);
  }, []);

  const start = useCallback(
    (mode: RunMode = 'run') => {
      const current = editorRef.current?.getTarget();
      if (!current?.text.trim()) {
        editorRef.current?.focus();
        return false;
      }
      nextId.current += 1;
      setRequest({
        id: nextId.current,
        statement: current.text,
        limit,
        mode,
        offset: current.start,
      });
      editorRef.current?.focus();
      if (syncUrl && mode === 'run') {
        onUrlQuery?.(trimStatement(current.text));
        setSearchParams(
          (prev) => {
            const params = new URLSearchParams(prev);
            params.set(QUERY_PARAM, trimStatement(current.text));
            if (limit === DEFAULT_LIMIT) params.delete(LIMIT_PARAM);
            else params.set(LIMIT_PARAM, limitParam(limit));
            return params;
          },
          { preventScrollReset: true, replace: true },
        );
      }
      return true;
    },
    [limit, setSearchParams, syncUrl, onUrlQuery],
  );

  const load = useCallback((sql: string) => {
    editorRef.current?.setValue(sql);
  }, []);

  const insert = useCallback((text: string) => {
    editorRef.current?.insert(text);
  }, []);

  const queryTable = useCallback(
    (table: string) => {
      editorRef.current?.setValue(`SELECT *\nFROM ${table}\nLIMIT 100`);
      start('run');
    },
    [start],
  );

  const loadMore = useCallback(
    (next: RowLimit) => {
      setLimit(next);
      setRequest((current) => {
        if (!current) return current;
        nextId.current += 1;
        return { ...current, id: nextId.current, limit: next };
      });
      if (syncUrl) {
        setSearchParams(
          (prev) => {
            const params = new URLSearchParams(prev);
            params.set(LIMIT_PARAM, limitParam(next));
            return params;
          },
          { preventScrollReset: true, replace: true },
        );
      }
    },
    [setSearchParams, syncUrl],
  );

  const applyFix = useCallback(
    (fix: SqlFix) => {
      if (!request) return;
      editorRef.current?.replaceRange(
        request.offset + fix.start,
        request.offset + fix.end,
        fix.text,
      );
      start(request.mode);
    },
    [request, start],
  );

  return {
    editorRef,
    onEditorReady,
    whenEditorReady,
    initialValue: initial.value,
    limit,
    run,
    problem,
    mark,
    start,
    load,
    insert,
    queryTable,
    loadMore,
    applyFix,
  };
}
