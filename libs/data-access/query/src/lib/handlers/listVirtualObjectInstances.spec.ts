import { describe, expect, it, vi } from 'vitest';
import { listVirtualObjectInstances } from './listVirtualObjectInstances.js';
import type { QueryContext } from './shared.js';
import { summarizeVirtualObjectInstances } from './summarizeVirtualObjectInstances.js';
import { VQUEUE_TARGET_COLUMNS_FEATURE } from '../uiFeatures.js';

function createContext(
  rowsById: Partial<Record<string, Record<string, unknown>[]>>,
  features = new Set([VQUEUE_TARGET_COLUMNS_FEATURE]),
) {
  const query = vi.fn(async (_sql: string, id: string) => ({
    rows: rowsById[id] ?? [],
  }));
  return { context: { query, features } as unknown as QueryContext, query };
}

const sqlOf = (query: ReturnType<typeof createContext>['query']) =>
  Object.fromEntries(query.mock.calls.map(([sql, id]) => [id, sql]));

function instanceRow(
  lockName: string,
  row: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    service_name: lockName.split('/')[0],
    lock_name: lockName,
    scope: null,
    status: 'idle',
    inbox: 0,
    last_enqueued_at: '2026-12-16T10:00:00.000Z',
    ...row,
  };
}

describe('listVirtualObjectInstances', () => {
  it('lists one row per instance with its status, inbox and handler', async () => {
    const { context, query } = createContext({
      'virtual-objects/backing-off-vqueues': [{ id: 'vq_1' }, { id: 'vq_2' }],
      'virtual-objects/instances': [
        instanceRow('acme.Cart/a/b', { status: 'backing-off', inbox: 2 }),
        instanceRow('acme.Cart/a/b', { scope: 'eu', status: 'running' }),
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
        `SELECT id
    FROM sys_vqueues
    WHERE stage = 'inbox'
      AND status = 'backing-off'
      AND has_lock = true
      AND target_service_name IN ('acme.Cart', 'Orders')
    LIMIT 10000`,
        'virtual-objects/backing-off-vqueues',
      ],
      [
        `SELECT *
    FROM (
    SELECT
      service_name,
      lock_name,
      scope,
      CASE
        WHEN SUM(num_running) > 0 THEN 'running'
        WHEN SUM(CASE WHEN id IN ('vq_1', 'vq_2') THEN 1 ELSE 0 END) > 0 THEN 'backing-off'
        WHEN SUM(num_paused) > 0 THEN 'paused'
        WHEN SUM(num_suspended) > 0 THEN 'suspended'
        WHEN SUM(num_inbox) > 0 THEN 'queued'
        ELSE 'idle'
      END AS status,
      SUM(num_inbox) - SUM(CASE WHEN id IN ('vq_1', 'vq_2') THEN 1 ELSE 0 END) AS inbox,
      MAX(last_enqueued_at) AS last_enqueued_at
    FROM sys_vqueue_meta
    WHERE service_name IN ('acme.Cart', 'Orders')
      AND lock_name IS NOT NULL
    GROUP BY service_name, lock_name, scope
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
    SELECT
      service_name,
      lock_name,
      scope,
      CASE
        WHEN SUM(num_running) > 0 THEN 'running'
        WHEN SUM(num_paused) > 0 THEN 'paused'
        WHEN SUM(num_suspended) > 0 THEN 'suspended'
        WHEN SUM(num_inbox) > 0 THEN 'queued'
        ELSE 'idle'
      END AS status,
      SUM(num_inbox) AS inbox,
      MAX(last_enqueued_at) AS last_enqueued_at
    FROM sys_vqueue_meta
    WHERE service_name IN ('Bob''s')
      AND lock_name IS NOT NULL
      AND SUBSTR(lock_name, STRPOS(lock_name, '/') + 1) ILIKE '%50\\%%'
      AND scope = 'eu'
      AND EXISTS (
        SELECT 1
        FROM state AS matching_state
        WHERE matching_state.service_name IN ('Bob''s')
          AND concat(matching_state.service_name, '/', matching_state.service_key) = sys_vqueue_meta.lock_name
          AND (matching_state.scope IS NOT DISTINCT FROM sys_vqueue_meta.scope)
          AND matching_state.key = 'it''s'
          AND matching_state.value_utf8 IN ('open', '"open"')
      )
    GROUP BY service_name, lock_name, scope
    )
    WHERE status = 'queued'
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

  it('reads the backing off queues of all services when the server has no target columns', async () => {
    const { context, query } = createContext({}, new Set());

    await listVirtualObjectInstances.call(context, { services: ['Cart'] });

    expect(sqlOf(query)['virtual-objects/backing-off-vqueues']).toBe(`SELECT id
    FROM sys_vqueues
    WHERE stage = 'inbox'
      AND status = 'backing-off'
      AND has_lock = true
    LIMIT 10000`);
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
  it('counts instances by status', async () => {
    const { context, query } = createContext({
      'virtual-objects/backing-off-vqueues': [{ id: 'vq_1' }],
      'virtual-objects/instances-by-status': [
        { status: 'backing-off', num_instances: 1 },
        { status: 'idle', num_instances: 12 },
      ],
    });

    const response = await summarizeVirtualObjectInstances.call(context, {
      services: ['Cart'],
    });

    expect(sqlOf(query)['virtual-objects/instances-by-status'])
      .toBe(`SELECT status, COUNT(*) AS num_instances
    FROM (
    SELECT
      service_name,
      lock_name,
      scope,
      CASE
        WHEN SUM(num_running) > 0 THEN 'running'
        WHEN SUM(CASE WHEN id IN ('vq_1') THEN 1 ELSE 0 END) > 0 THEN 'backing-off'
        WHEN SUM(num_paused) > 0 THEN 'paused'
        WHEN SUM(num_suspended) > 0 THEN 'suspended'
        WHEN SUM(num_inbox) > 0 THEN 'queued'
        ELSE 'idle'
      END AS status,
      SUM(num_inbox) - SUM(CASE WHEN id IN ('vq_1') THEN 1 ELSE 0 END) AS inbox,
      MAX(last_enqueued_at) AS last_enqueued_at
    FROM sys_vqueue_meta
    WHERE service_name IN ('Cart')
      AND lock_name IS NOT NULL
    GROUP BY service_name, lock_name, scope
    )
    GROUP BY status`);
    expect(await response.json()).toEqual({
      byStatus: {
        running: 0,
        'backing-off': 1,
        paused: 0,
        suspended: 0,
        queued: 0,
        idle: 12,
      },
    });
  });
});
