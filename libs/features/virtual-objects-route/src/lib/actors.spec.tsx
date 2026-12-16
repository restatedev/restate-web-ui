import { act, cleanup, renderHook } from '@testing-library/react';
import { type components } from '@restate/data-access-admin-api-spec';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type ActorActivity,
  type ActorKeyFilter,
  useActorKeys,
} from './actors';

type ServiceMetadata = components['schemas']['ServiceMetadata'];
type Answer = object[] | Error | 'pending';

const server = vi.hoisted(() => ({
  queries: [] as string[],
  answer: (_query: string): Answer => [],
}));

vi.mock('@restate/data-access-admin-api-hooks', async () => {
  const { useMemo } = await import('react');
  return {
    useSqlQueries: (queries: string[]) => {
      const key = JSON.stringify(queries);
      return useMemo(
        () =>
          (JSON.parse(key) as string[]).map((query) => {
            const answer = query ? server.answer(query) : 'pending';
            if (query) server.queries.push(query);
            return {
              data: Array.isArray(answer) ? { rows: answer } : undefined,
              error: answer instanceof Error ? answer : null,
              isPending: answer === 'pending',
              isSuccess: Array.isArray(answer),
              isError: answer instanceof Error,
              isFetching: false,
              dataUpdatedAt: 1,
              refetch: vi.fn(),
            };
          }),
        [key],
      );
    },
  };
});

const services = [
  {
    name: 'acme.Cart',
    handlers: [
      { name: 'add', ty: 'Exclusive' },
      { name: 'peek', ty: 'Shared' },
    ],
  },
] as unknown as ServiceMetadata[];
const SORT = { column: 'lastCall', direction: 'descending' } as const;
const SCOPED = `service_name IN ('acme.Cart') AND scope IS NULL`;
const STORED = `SELECT service_name, concat(service_name, '/', service_key) AS lock_name FROM sys_object_state WHERE ${SCOPED}`;
const WITH_QUEUE = `stored.lock_name NOT IN (SELECT lock_name FROM sys_vqueue_meta WHERE ${SCOPED} AND lock_name IS NOT NULL)`;

function queue(key: string, counters: Record<string, number> = {}) {
  return {
    id: `vq_${key}`,
    service_name: 'acme.Cart',
    lock_name: `acme.Cart/${key}`,
    num_inbox: 0,
    num_running: 0,
    num_suspended: 0,
    num_paused: 0,
    num_finished: 0,
    last_enqueued_at: '2026-12-16T10:00:00Z',
    created_at: '2026-12-15T10:00:00Z',
    ...counters,
  };
}

function stored(key: string) {
  return { service_name: 'acme.Cart', lock_name: `acme.Cart/${key}` };
}

function live(key: string, stage: string, status: string, handler = 'add') {
  return { service: 'acme.Cart', key, handler, stage, status };
}

function answerWith({
  queues = [],
  storedKeys = [],
  storedRows = 0,
  retrying = [],
  holders = [],
  queued = [],
  outcomes = [],
}: {
  queues?: ReturnType<typeof queue>[];
  storedKeys?: ReturnType<typeof stored>[] | Error | 'pending';
  storedRows?: number;
  retrying?: object[];
  holders?: object[];
  queued?: object[];
  outcomes?: object[];
}) {
  const sum = (test: (row: ReturnType<typeof queue>) => boolean) =>
    queues.filter(test).length;
  server.answer = (query) => {
    if (query.startsWith('SELECT count(*) AS total, sum(')) {
      return [
        {
          total: queues.length,
          running: sum((row) => row.num_running > 0),
          paused: 0,
          waiting: 0,
          inbox: sum((row) => !row.num_running && row.num_inbox > 0),
        },
      ];
    }
    if (query.startsWith('SELECT count(*) AS total FROM')) {
      return [{ total: storedRows }];
    }
    if (query.startsWith('SELECT service_name, lock_name FROM')) {
      return storedKeys;
    }
    if (query.startsWith('SELECT id, service_name')) return queues;
    if (query.includes("status = 'backing-off'")) return retrying;
    if (query.includes("stage = 'inbox'")) return queued;
    if (query.includes('FROM sys_vqueues')) return holders;
    if (query.includes('FROM sys_invocation_status')) return outcomes;
    if (query.includes('sum(value_length)')) {
      return [{ service_name: 'acme.Cart', service_key: 'idle.1', size: 694 }];
    }
    return [];
  };
}

function render(
  options: { keyFilters?: ActorKeyFilter[]; now?: ActorActivity } = {},
) {
  const keyFilters = options.keyFilters ?? [];
  return renderHook(() =>
    useActorKeys({ services, keyFilters, now: options.now, sort: SORT }),
  ).result;
}

beforeEach(() => {
  server.queries = [];
  answerWith({});
});

afterEach(cleanup);

describe('useActorKeys, Actors without a queue', () => {
  it('lists an Actor whose invocations expired, as Idle and after the others', () => {
    answerWith({ queues: [queue('busy')], storedKeys: [stored('idle.1')] });
    const result = render();

    expect(result.current.rows.map(({ key }) => key)).toEqual([
      'busy',
      'idle.1',
    ]);
    expect(result.current.rows[1]).toMatchObject({
      service: 'acme.Cart',
      activity: 'idle',
      size: 694,
    });
    expect(result.current.counts).toMatchObject({
      total: 2,
      byActivity: { idle: 2 },
    });
    expect(result.current.isIdlePartial).toBe(false);
    expect(server.queries).toContain(
      `SELECT service_name, lock_name FROM (${STORED} LIMIT 100000) AS stored WHERE ${WITH_QUEUE} GROUP BY service_name, lock_name LIMIT 1001`,
    );
    expect(server.queries).toContain(
      `SELECT count(*) AS total FROM (${STORED} LIMIT 100000)`,
    );
  });

  it('lists them under Idle and leaves them out of the other statuses', () => {
    answerWith({ storedKeys: [stored('idle.1')] });

    expect(render({ now: 'idle' }).current.rows).toHaveLength(1);
    expect(render({ now: 'running' }).current.rows).toHaveLength(0);
  });

  it('reads an exact key directly', () => {
    render({ keyFilters: [{ operation: 'EQUALS', value: 'idle.1' }] });

    expect(server.queries).toContain(
      `SELECT service_name, lock_name FROM (${STORED} AND service_key = 'idle.1' LIMIT 100000) AS stored WHERE stored.lock_name NOT IN (SELECT lock_name FROM sys_vqueue_meta WHERE ${SCOPED} AND lock_name IS NOT NULL AND lock_name IN ('acme.Cart/idle.1')) GROUP BY service_name, lock_name LIMIT 1001`,
    );
  });

  it('finds a whole key typed into a partial filter beyond the read limit', () => {
    render({
      keyFilters: [
        { operation: 'CONTAINS', value: 'idle.1' },
        { operation: 'CONTAINS', value: 'idle' },
      ],
    });

    expect(server.queries).toContain(
      `SELECT service_name, lock_name FROM (SELECT * FROM (${STORED} LIMIT 100000) UNION ALL SELECT * FROM (${STORED} AND service_key IN ('idle.1', 'idle') LIMIT 100000)) AS stored WHERE ${WITH_QUEUE} AND SUBSTR(lock_name, STRPOS(lock_name, '/') + 1) ILIKE '%idle.1%' AND SUBSTR(lock_name, STRPOS(lock_name, '/') + 1) ILIKE '%idle%' GROUP BY service_name, lock_name LIMIT 1001`,
    );
  });

  it('says the total is not exact when a limit is reached or the read fails', () => {
    answerWith({ queues: [queue('busy')], storedRows: 100_000 });
    expect(render().current.isIdlePartial).toBe(true);

    answerWith({
      storedKeys: Array.from({ length: 1_001 }, (_, index) =>
        stored(`key-${index}`),
      ),
    });
    const limited = render();
    expect(limited.current.isIdlePartial).toBe(true);
    expect(limited.current.counts?.total).toBe(1_000);

    answerWith({ queues: [queue('busy')], storedKeys: new Error('no table') });
    const failed = render();
    expect(failed.current.isIdlePartial).toBe(true);
    expect(failed.current.error).toBeNull();
    expect(failed.current.rows).toHaveLength(1);

    answerWith({ storedKeys: new Error('no table') });
    expect(render().current.error?.message).toBe('no table');
  });

  it('keeps loading instead of showing an empty list while it reads them', () => {
    answerWith({ storedKeys: 'pending' });
    expect(render().current.isPending).toBe(true);

    answerWith({ queues: [queue('busy')], storedKeys: 'pending' });
    const result = render();
    expect(result.current.isPending).toBe(false);
    expect(result.current.isIdlePending).toBe(true);
  });

  it('loads them 250 at a time', () => {
    answerWith({
      queues: [queue('busy')],
      storedKeys: Array.from({ length: 300 }, (_, index) =>
        stored(`key-${index}`),
      ),
    });
    const result = render();

    expect(result.current.rows).toHaveLength(251);
    expect(result.current.hasMore).toBe(true);
    act(() => result.current.loadMore());
    expect(result.current.rows).toHaveLength(301);
    expect(result.current.hasMore).toBe(false);
    expect(result.current.pages).toHaveLength(2);
  });
});

describe('useActorKeys, who holds the key', () => {
  it('reads waiting calls only for keys that nothing holds, one row per handler', () => {
    answerWith({
      queues: [
        queue('busy', { num_running: 1, num_inbox: 20_000 }),
        queue('retrying', { num_inbox: 20_000 }),
        queue('later', { num_inbox: 1 }),
        queue('between-attempts', { num_running: 1 }),
      ],
      retrying: [
        live('retrying', 'inbox', 'backing-off', 'sync'),
        live('between-attempts', 'inbox', 'backing-off', 'sync'),
      ],
      holders: [live('busy', 'running', 'running')],
      queued: [live('later', 'inbox', 'scheduled')],
    });
    const result = render();

    expect(
      result.current.rows.map(({ key, callStatus, activeHandler }) => [
        key,
        callStatus,
        activeHandler,
      ]),
    ).toEqual([
      ['busy', 'running', 'add'],
      ['retrying', 'backing-off', 'sync'],
      ['later', 'scheduled', 'add'],
      ['between-attempts', 'running', 'sync'],
    ]);
    const reads = server.queries.filter(
      (query) =>
        query.includes('FROM sys_vqueues') && query.includes(' id IN ('),
    );
    const COLUMNS =
      'SELECT target_service_name AS service, target_service_key AS key, target_handler_name AS handler, stage, status FROM sys_vqueues';
    expect(reads).toEqual([
      `${COLUMNS} WHERE stage IN ('running', 'suspended', 'paused') AND id IN ('vq_busy', 'vq_retrying', 'vq_later', 'vq_between-attempts')`,
      `${COLUMNS} WHERE stage = 'inbox' AND id IN ('vq_later') GROUP BY target_service_name, target_service_key, target_handler_name, stage, status ORDER BY bool_or(has_lock) DESC, min(run_at), min(sequence_number)`,
    ]);
  });
});

describe('useActorKeys, last result', () => {
  it('marks an idle key whose last call failed, and reads only the listed keys', () => {
    const outcome = (key: string, result: string, at: string) => ({
      service: 'acme.Cart',
      key,
      handler: 'add',
      result,
      at,
    });
    answerWith({
      queues: [
        queue('failed', { num_finished: 2 }),
        queue('fixed', { num_finished: 2 }),
        queue('busy', { num_running: 1, num_finished: 5 }),
      ],
      outcomes: [
        outcome('failed', 'success', '2026-12-16T09:00:00Z'),
        outcome('failed', 'failure', '2026-12-16T10:00:00Z'),
        outcome('fixed', 'failure', '2026-12-16T09:00:00Z'),
        outcome('fixed', 'success', '2026-12-16T10:00:00Z'),
      ],
    });
    const result = render();

    expect(
      result.current.rows.map(({ key, lastCallFailed }) => [
        key,
        lastCallFailed,
      ]),
    ).toEqual([
      ['failed', true],
      ['fixed', false],
      ['busy', false],
    ]);
    expect(
      server.queries.find((query) =>
        query.includes('FROM sys_invocation_status'),
      ),
    ).toContain(
      `WHERE scope IS NULL AND target_service_key IN ('failed', 'fixed') AND (`,
    );
  });
});
