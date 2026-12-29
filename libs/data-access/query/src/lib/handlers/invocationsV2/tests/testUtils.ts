import { afterEach, beforeEach, vi } from 'vitest';
import { query as queryRouter } from '../../../query.js';
import { clearJournalCache } from '../../journalCache.js';
import { createQueryContext } from '../../shared.js';

export type SqlResponder = (
  sql: string,
) => Promise<Record<string, unknown>[]> | Record<string, unknown>[];

const BASE_URL = 'http://query.test';

export function createTestContext(features: string[] = []) {
  return createQueryContext(BASE_URL, new Headers(), new Set(features));
}

export function rawInvocation(
  id: string,
  overrides: Record<string, unknown> = {},
) {
  return {
    id,
    target: `Greeter/${id}/run`,
    target_service_name: 'Greeter',
    target_service_key: id,
    target_handler_name: 'run',
    target_service_ty: 'workflow',
    status: 'ready',
    created_at: '2026-01-01T00:00:00.000Z',
    modified_at: '2026-01-01T00:00:00.000Z',
    scheduled_start_at: null,
    completed_at: null,
    pinned_service_protocol_version: 7,
    retry_count: 0,
    ...overrides,
  };
}

export function createInvocationV2QueryTestHarness() {
  const sql: string[] = [];
  let responder: SqlResponder = () => [];

  beforeEach(() => {
    sql.length = 0;
    responder = () => [];
    clearJournalCache();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL | Request) => {
        const request =
          input instanceof Request ? input : new Request(input.toString());
        const body = (await request.clone().json()) as { query: string };
        const statement = body.query.trim();
        const normalizedStatement = statement
          .replace(/\s+/g, ' ')
          .replace(/\(\s+/g, '(')
          .replace(/\s+\)/g, ')')
          .trim();
        sql.push(statement);
        return Response.json({ rows: await responder(normalizedStatement) });
      }),
    );
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  return {
    sql,
    setResponder(nextResponder: SqlResponder) {
      responder = nextResponder;
    },
    post(path: string, body: unknown, features?: string[]) {
      return queryRouter(
        new Request(`${BASE_URL}/query${path}`, {
          method: 'POST',
          body: JSON.stringify(body),
        }),
        createTestContext(features),
      );
    },
    get(path: string, features?: string[]) {
      return queryRouter(
        new Request(`${BASE_URL}/query${path}`),
        createTestContext(features),
      );
    },
  };
}
