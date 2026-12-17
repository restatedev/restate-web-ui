import { describe, expect, it, vi } from 'vitest';
import { listVirtualObjectInstances } from './listVirtualObjectInstances.js';
import type { QueryContext } from './shared.js';
import { summarizeVirtualObjectInstances } from './summarizeVirtualObjectInstances.js';
import {
  QUERY_ENGINE_V2_DEFAULT_FEATURE,
  VQUEUE_TARGET_COLUMNS_FEATURE,
} from '../uiFeatures.js';

function createContext(
  rowsById: Partial<Record<string, Record<string, unknown>[]>>,
  features = new Set([VQUEUE_TARGET_COLUMNS_FEATURE]),
) {
  const query = vi.fn(async (_sql: string, id: string) => ({
    rows: rowsById[id] ?? [],
  }));
  return { context: { query, features } as unknown as QueryContext, query };
}

const vqueueRows = ({
  services,
  rank,
  inbox = 'num_inbox AS inbox',
  columns = '',
  conditions,
}: {
  services: string;
  rank: string;
  inbox?: string;
  columns?: string;
  conditions: string;
}) => `SELECT lock_name, scope, ${rank} AS status_rank, ${inbox}, last_enqueued_at${columns}
      FROM sys_vqueue_meta
      WHERE service_name IN (${services})
        AND lock_name IS NOT NULL
        AND num_inbox + num_running + num_suspended + num_paused + num_finished > 0${conditions}`;

const grouped = (rows: string) => `SELECT
        lock_name,
        scope,
        MAX(status_rank) AS status_rank,
        SUM(inbox) AS inbox,
        MAX(last_enqueued_at) AS last_enqueued_at
      FROM (
      ${rows}
      )
      GROUP BY lock_name, scope`;

const RANK =
  'CASE WHEN num_running > 0 THEN 5 WHEN num_paused > 0 THEN 3 WHEN num_suspended > 0 THEN 2 WHEN num_inbox > 0 THEN 1 ELSE 0 END';

const unfiltered = (rows: Parameters<typeof vqueueRows>[0]) =>
  `${vqueueRows({ ...rows, conditions: '\n        AND scope IS NULL' })}
      UNION ALL
      ${grouped(vqueueRows({ ...rows, conditions: '\n        AND scope IS NOT NULL' }))}`;

const sqlOf = (query: ReturnType<typeof createContext>['query']) =>
  Object.fromEntries(query.mock.calls.map(([sql, id]) => [id, sql]));

function instanceRow(
  lockName: string,
  row: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    lock_name: lockName,
    scope: null,
    status_rank: 0,
    inbox: 0,
    last_enqueued_at: '2026-12-16T10:00:00.000Z',
    ...row,
  };
}

describe('listVirtualObjectInstances', () => {
  it('lists one row per instance with its status, inbox and handler', async () => {
    const { context, query } = createContext({
      'virtual-objects/waiting-lock-holders': [
        { id: 'vq_1', status: 'backing-off' },
        { id: 'vq_2', status: 'ready' },
      ],
      'virtual-objects/instances': [
        instanceRow('acme.Cart/a/b', { status_rank: 4, inbox: 2 }),
        instanceRow('acme.Cart/a/b', { scope: 'eu', status_rank: '5' }),
        instanceRow('Orders/1', { last_enqueued_at: null }),
      ],
      'virtual-objects/lock-holders': [
        { lock_name: 'acme.Cart/a/b', scope: null, acquired_by: 'inv_1' },
        { lock_name: 'acme.Cart/a/b', scope: 'eu', acquired_by: 'mut_1' },
      ],
      'virtual-objects/lock-holder-handlers': [
        { id: 'inv_1', target_handler_name: 'checkout' },
      ],
    });

    const response = await listVirtualObjectInstances.call(context, {
      services: ['acme.Cart', 'Orders'],
    });

    expect(query.mock.calls).toEqual([
      [
        `SELECT id, status
    FROM sys_vqueues
    WHERE stage = 'inbox'
      AND has_lock = true
      AND target_service_name IN ('acme.Cart', 'Orders')
    LIMIT 10000`,
        'virtual-objects/waiting-lock-holders',
      ],
      [
        `SELECT *
    FROM (
    ${unfiltered({
      services: "'acme.Cart', 'Orders'",
      rank: "CASE WHEN num_running > 0 THEN 5 WHEN num_inbox > 0 AND id IN ('vq_1') THEN 4 WHEN num_paused > 0 THEN 3 WHEN num_suspended > 0 THEN 2 WHEN num_inbox > 0 THEN 1 ELSE 0 END",
      inbox:
        "num_inbox - CASE WHEN num_inbox > 0 AND id IN ('vq_1', 'vq_2') THEN 1 ELSE 0 END AS inbox",
      conditions: '',
    })}
    )
    ORDER BY last_enqueued_at DESC NULLS LAST, lock_name ASC, scope ASC NULLS FIRST
    LIMIT 251`,
        'virtual-objects/instances',
      ],
      [
        `SELECT lock_name, scope, acquired_by
    FROM sys_locks
    WHERE acquired_by IS NOT NULL
      AND ((scope IS NULL AND lock_name IN ('acme.Cart/a/b')) OR (scope = 'eu' AND lock_name IN ('acme.Cart/a/b')))`,
        'virtual-objects/lock-holders',
      ],
      [
        `SELECT id, target_handler_name
    FROM sys_invocation_status
    WHERE id IN ('inv_1')`,
        'virtual-objects/lock-holder-handlers',
      ],
    ]);
    expect(await response.json()).toEqual({
      rows: [
        {
          service: 'acme.Cart',
          key: 'a/b',
          status: 'backing-off',
          inbox: 2,
          lastEnqueuedAt: '2026-12-16T10:00:00.000Z',
          handler: 'checkout',
        },
        {
          service: 'acme.Cart',
          key: 'a/b',
          scope: 'eu',
          status: 'running',
          inbox: 0,
          lastEnqueuedAt: '2026-12-16T10:00:00.000Z',
        },
        { service: 'Orders', key: '1', status: 'idle', inbox: 0 },
      ],
    });
  });

  it('filters by status, key, scope and state value', async () => {
    const { context, query } = createContext({});

    await listVirtualObjectInstances.call(context, {
      services: ["Bob's"],
      filters: [
        { field: 'key', type: 'STRING', operation: 'CONTAINS', value: '50%' },
        { field: 'scope', type: 'STRING', operation: 'EQUALS', value: 'eu' },
      ],
      stateFilters: [
        {
          field: "it's",
          type: 'STRING',
          operation: 'EQUALS',
          value: 'open',
        },
      ],
      status: 'queued',
      sort: { field: 'inbox', order: 'DESC' },
    });

    expect(sqlOf(query)['virtual-objects/instances']).toBe(`SELECT *
    FROM (
    ${grouped(`${vqueueRows({
      services: "'Bob''s'",
      rank: RANK,
      columns: ', 1 AS source',
      conditions: `
      AND SUBSTR(lock_name, STRPOS(lock_name, '/') + 1) ILIKE '%50\\%%'
      AND scope = 'eu'`,
    })}
      UNION ALL
      SELECT concat(service_name, '/', service_key) AS lock_name, scope, NULL AS status_rank, 0 AS inbox, NULL AS last_enqueued_at, 2 AS source
      FROM state
      WHERE service_name IN ('Bob''s')
        AND key = 'it''s' AND value_utf8 IN ('open', '"open"')
      AND service_key ILIKE '%50\\%%'
      AND scope = 'eu'`)}
      HAVING BIT_OR(source) = 3
    )
    WHERE status_rank = 1
    ORDER BY inbox DESC NULLS LAST, lock_name ASC, scope ASC NULLS FIRST
    LIMIT 251`);
  });

  it.each([
    [
      { field: 'last_enqueued_at', order: 'DESC' } as const,
      {
        service: 'Cart',
        key: '9',
        inbox: 3,
        lastEnqueuedAt: '2026-12-16T10:00:00.000Z',
      },
      `(last_enqueued_at < '2026-12-16T10:00:00.000Z' OR (last_enqueued_at = '2026-12-16T10:00:00.000Z' AND (lock_name > 'Cart/9' OR (lock_name = 'Cart/9' AND scope IS NOT NULL))) OR last_enqueued_at IS NULL)`,
    ],
    [
      { field: 'inbox', order: 'ASC' } as const,
      { service: 'Cart', key: '9', scope: 'eu', inbox: 3 },
      `(inbox > 3 OR (inbox = 3 AND (lock_name > 'Cart/9' OR (lock_name = 'Cart/9' AND scope > 'eu'))) OR inbox IS NULL)`,
    ],
    [
      { field: 'last_enqueued_at', order: 'ASC' } as const,
      { service: 'Cart', key: '9', inbox: 0 },
      `(last_enqueued_at IS NULL AND (lock_name > 'Cart/9' OR (lock_name = 'Cart/9' AND scope IS NOT NULL)))`,
    ],
  ])('continues after the cursor for %o', async (sort, cursor, condition) => {
    const { context, query } = createContext({});

    await listVirtualObjectInstances.call(context, {
      services: ['Cart'],
      sort,
      cursor,
    });

    expect(sqlOf(query)['virtual-objects/instances']).toContain(
      `)\n    WHERE ${condition}\n    ORDER BY ${sort.field} ${sort.order} NULLS LAST`,
    );
  });

  it('returns a cursor only when more instances exist', async () => {
    const rows = Array.from({ length: 251 }, (_, index) =>
      instanceRow(`Cart/${index}`, { inbox: 251 - index }),
    );
    const { context } = createContext({ 'virtual-objects/instances': rows });
    const full = await (
      await listVirtualObjectInstances.call(context, { services: ['Cart'] })
    ).json();

    expect(full.rows).toHaveLength(250);
    expect(full.nextCursor).toEqual({
      service: 'Cart',
      key: '249',
      inbox: 2,
      lastEnqueuedAt: '2026-12-16T10:00:00.000Z',
    });

    const last = await (
      await listVirtualObjectInstances.call(
        createContext({ 'virtual-objects/instances': rows.slice(0, 250) })
          .context,
        { services: ['Cart'] },
      )
    ).json();
    expect(last.rows).toHaveLength(250);
    expect(last.nextCursor).toBeUndefined();
  });

  it('reads the waiting lock holders of all services when the server has no target columns', async () => {
    const { context, query } = createContext({}, new Set());

    await listVirtualObjectInstances.call(context, { services: ['Cart'] });

    expect(sqlOf(query)['virtual-objects/waiting-lock-holders'])
      .toBe(`SELECT id, status
    FROM sys_vqueues
    WHERE stage = 'inbox'
      AND has_lock = true
    LIMIT 10000`);
  });

  it('reads the waiting lock holders from the entries table on the V2 engine', async () => {
    const { context, query } = createContext(
      {},
      new Set([QUERY_ENGINE_V2_DEFAULT_FEATURE]),
    );

    await listVirtualObjectInstances.call(context, { services: ['Cart'] });

    expect(sqlOf(query)['virtual-objects/waiting-lock-holders']).toContain(
      `SELECT vqueue_id AS id, status
    FROM sys_vqueue_entry_status`,
    );
  });

  it('sends no query without services', async () => {
    const { context, query } = createContext({});
    const response = await listVirtualObjectInstances.call(context, {
      services: [],
    });

    expect(await response.json()).toEqual({ rows: [] });
    expect(query).not.toHaveBeenCalled();
  });

  it('rejects an unsupported filter or sort', async () => {
    const { context } = createContext({});
    const badFilter = await listVirtualObjectInstances.call(context, {
      services: ['Cart'],
      filters: [
        {
          field: 'status' as 'key',
          type: 'STRING',
          operation: 'EQUALS',
          value: 'idle',
        },
      ],
    });
    const badSort = await listVirtualObjectInstances.call(context, {
      services: ['Cart'],
      sort: { field: 'lock_name' as 'inbox', order: 'ASC' },
    });

    expect([badFilter.status, await badFilter.text()]).toEqual([
      400,
      'Unsupported filter field: status',
    ]);
    expect([badSort.status, await badSort.text()]).toEqual([
      400,
      'Unsupported sort field: lock_name',
    ]);
  });
});

describe('summarizeVirtualObjectInstances', () => {
  it('counts instances and objects that only have state, from a bounded number of rows', async () => {
    const { context, query } = createContext({
      'virtual-objects/instances-by-status': [
        { status_rank: 3, sources: 1, num_instances: 1, num_rows: 1 },
        { status_rank: '0', sources: '3', num_instances: 12, num_rows: 30 },
        { status_rank: 0, sources: 2, num_instances: 5, num_rows: 9 },
      ],
    });

    const response = await summarizeVirtualObjectInstances.call(context, {
      services: ['Cart'],
    });

    expect(sqlOf(query)['virtual-objects/instances-by-status'])
      .toBe(`SELECT status_rank, sources, COUNT(*) AS num_instances, SUM(num_rows) AS num_rows
    FROM (
      SELECT
        lock_name,
        scope,
        MAX(status_rank) AS status_rank,
        BIT_OR(source) AS sources,
        COUNT(*) AS num_rows
      FROM (
      SELECT lock_name, scope, ${RANK} AS status_rank, 1 AS source
      FROM sys_vqueue_meta
      WHERE service_name IN ('Cart')
        AND lock_name IS NOT NULL
        AND num_inbox + num_running + num_suspended + num_paused + num_finished > 0
      UNION ALL
      SELECT concat(service_name, '/', service_key) AS lock_name, scope, 0 AS status_rank, 2 AS source
      FROM state
      WHERE service_name IN ('Cart')
      LIMIT 100001
      )
      GROUP BY lock_name, scope
    )
    GROUP BY status_rank, sources`);
    expect(await response.json()).toEqual({
      byStatus: {
        running: 0,
        'backing-off': 0,
        paused: 1,
        suspended: 0,
        queued: 0,
        idle: 17,
      },
      truncated: false,
    });
  });

  it('counts only the instances that match every state filter', async () => {
    const { context, query } = createContext({
      'virtual-objects/instances-by-status': [
        { status_rank: 5, sources: 7, num_instances: 2, num_rows: 6 },
        { status_rank: 0, sources: 6, num_instances: 3, num_rows: 6 },
        { status_rank: 5, sources: 3, num_instances: 40, num_rows: 80 },
        { status_rank: 0, sources: 1, num_instances: 50, num_rows: 50 },
      ],
    });

    const response = await summarizeVirtualObjectInstances.call(context, {
      services: ['Cart'],
      stateFilters: ['open', 'late'].map((value) => ({
        field: value,
        type: 'STRING' as const,
        operation: 'EQUALS' as const,
        value,
      })),
    });

    expect(sqlOf(query)['virtual-objects/instances-by-status']).toContain(
      "AND key = 'late' AND value_utf8 IN ('late', '\"late\"')",
    );
    expect((await response.json()).byStatus).toMatchObject({
      running: 2,
      idle: 3,
    });
  });

  it.each([
    [100_000, true],
    [100_001, false],
  ])('with %i rows, has counts: %s', async (num_rows, hasCounts) => {
    const { context } = createContext({
      'virtual-objects/instances-by-status': [
        { status_rank: 0, sources: 1, num_instances: num_rows - 1, num_rows },
      ],
    });

    const response = await summarizeVirtualObjectInstances.call(context, {
      services: ['Cart'],
    });

    expect('byStatus' in (await response.json())).toBe(hasCounts);
  });

  it('says when more lock holders wait than it can read', async () => {
    const { context } = createContext({
      'virtual-objects/waiting-lock-holders': Array.from(
        { length: 10_000 },
        (_, index) => ({ id: `vq_${index}`, status: 'backing-off' }),
      ),
    });

    const response = await summarizeVirtualObjectInstances.call(context, {
      services: ['Cart'],
    });

    expect((await response.json()).truncated).toBe(true);
  });
});
