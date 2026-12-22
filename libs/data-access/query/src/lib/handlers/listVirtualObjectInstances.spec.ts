import { describe, expect, it, vi } from 'vitest';
import { listVirtualObjectInstances } from './listVirtualObjectInstances.js';
import type { QueryContext } from './shared.js';
import {
  QUERY_ENGINE_V2_DEFAULT_FEATURE,
  VQUEUE_TARGET_COLUMNS_FEATURE,
} from '../uiFeatures.js';

function createContext(
  rowsById: Partial<Record<string, Record<string, unknown>[] | Error>>,
  features = new Set([VQUEUE_TARGET_COLUMNS_FEATURE]),
) {
  const query = vi.fn(async (_sql: string, id: string) => {
    const rows = rowsById[id] ?? [];
    if (rows instanceof Error) throw rows;
    return { rows };
  });
  return { context: { query, features } as unknown as QueryContext, query };
}

const RANK =
  'CASE WHEN num_running > 0 THEN 5 WHEN num_inbox > 0 AND holder_backs_off = 1 THEN 4 WHEN num_paused > 0 THEN 3 WHEN num_suspended > 0 THEN 2 WHEN num_inbox > 0 THEN 1 ELSE 0 END';

const RANK_WITHOUT_HOLDERS =
  'CASE WHEN num_running > 0 THEN 5 WHEN num_paused > 0 THEN 3 WHEN num_suspended > 0 THEN 2 WHEN num_inbox > 0 THEN 1 ELSE 0 END';

const INBOX =
  'num_inbox - CASE WHEN num_inbox > 0 AND holder_queue_id IS NOT NULL THEN 1 ELSE 0 END AS inbox';

const lockHolders = (services: string) =>
  `SELECT id AS holder_queue_id, MAX(CASE WHEN status = 'backing-off' THEN 1 ELSE 0 END) AS holder_backs_off FROM sys_vqueues WHERE stage = 'inbox' AND has_lock = true AND target_service_name IN (${services}) GROUP BY id`;

interface Rows {
  services: string;
  columns?: string;
  conditions?: string;
}

const metaRows = (
  { services, conditions = '' }: Rows,
  columns: string,
) => `SELECT lock_name, scope, ${columns}
      FROM sys_vqueue_meta
      WHERE service_name IN (${services})
        AND lock_name IS NOT NULL
        AND num_inbox + num_running + num_suspended + num_paused + num_finished > 0${conditions}`;

const vqueueRows = (
  rows: Rows,
) => `SELECT lock_name, scope, ${RANK} AS status_rank, ${INBOX}, last_enqueued_at${rows.columns ?? ''}
      FROM (${lockHolders(rows.services)})
      RIGHT JOIN (
      ${metaRows(rows, 'id, limit_key, last_enqueued_at, num_inbox, num_running, num_suspended, num_paused')}
      UNION ALL
      SELECT NULL AS lock_name, NULL AS scope, NULL AS id, NULL AS limit_key, NULL AS last_enqueued_at, NULL AS num_inbox, NULL AS num_running, NULL AS num_suspended, NULL AS num_paused FROM (SELECT UNNEST(RANGE(0)))
      ) ON holder_queue_id = id`;

const vqueueRowsWithoutHolders = (rows: Rows) =>
  metaRows(
    rows,
    `${RANK_WITHOUT_HOLDERS} AS status_rank, num_inbox AS inbox, last_enqueued_at${rows.columns ?? ''}`,
  );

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

const queues = (rows: Rows) => vqueueRows({ ...rows, columns: ', limit_key' });

const unfiltered = (rows: Rows, toRows = vqueueRows) =>
  `${toRows({ ...rows, conditions: '\n        AND scope IS NULL' })}
      UNION ALL
      ${grouped(toRows({ ...rows, conditions: '\n        AND scope IS NOT NULL' }))}`;

type Query = ReturnType<typeof createContext>['query'];
const sqlOf = (query: Query) =>
  Object.fromEntries(query.mock.calls.map(([sql, id]) => [id, sql]));
const idsOf = (query: Query) => query.mock.calls.map(([, id]) => id);

const object = (lock_name: string, scope: string | null = null) => ({
  lock_name,
  scope,
});
const manyObjects = (length: number) =>
  Array.from({ length }, (_, index) => object(`Cart/${index}`));
const stateFilter = (field: string, value: string) => ({
  field,
  type: 'STRING' as const,
  operation: 'EQUALS' as const,
  value,
});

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
      'virtual-objects/queues': [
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
        `SELECT *
    FROM (
    ${queues({ services: "'acme.Cart', 'Orders'" })}
    )
    ORDER BY limit_key IS NULL ASC, last_enqueued_at DESC NULLS LAST, lock_name ASC, scope ASC NULLS FIRST
    LIMIT 251`,
        'virtual-objects/queues',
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
      [expect.any(String), 'virtual-objects/first-objects-with-state'],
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

  it('groups the VQueues of an instance when a limit key is in use', async () => {
    const { context, query } = createContext({
      'virtual-objects/queues': [
        { ...instanceRow('Cart/1', { scope: 'eu' }), limit_key: 'gold' },
      ],
      'virtual-objects/instances': [
        instanceRow('Cart/1', { scope: 'eu', status_rank: 1, inbox: 5 }),
      ],
    });

    const response = await listVirtualObjectInstances.call(context, {
      services: ['Cart'],
      status: 'queued',
      sort: { field: 'inbox', order: 'DESC' },
    });

    const order =
      'inbox DESC NULLS LAST, lock_name ASC, scope ASC NULLS FIRST\n    LIMIT 251';
    const rows = { services: "'Cart'" };
    expect(sqlOf(query)).toMatchObject({
      'virtual-objects/queues': `SELECT *
    FROM (
    ${queues(rows)}
    )
    WHERE limit_key IS NOT NULL OR (status_rank = 1)
    ORDER BY limit_key IS NULL ASC, ${order}`,
      'virtual-objects/instances': `SELECT *
    FROM (
    ${unfiltered(rows)}
    )
    WHERE status_rank = 1
    ORDER BY ${order}`,
    });
    expect((await response.json()).rows).toMatchObject([
      { key: '1', scope: 'eu', status: 'queued', inbox: 5 },
    ]);
  });

  describe('with state filters', () => {
    it('looks up the matching objects by name and reads nothing twice', async () => {
      const { context, query } = createContext({
        'virtual-objects/objects-with-state': [
          object("Bob's/old"),
          object("Bob's/50%"),
          object("Bob's/50%", 'eu'),
        ],
        'virtual-objects/queues': [instanceRow("Bob's/50%")],
      });

      const response = await listVirtualObjectInstances.call(context, {
        services: ["Bob's"],
        filters: [
          { field: 'key', type: 'STRING', operation: 'CONTAINS', value: 'A%' },
        ],
        stateFilters: [
          stateFilter("it's", 'open'),
          { ...stateFilter('note', 'Late'), operation: 'NOT_CONTAINS' },
        ],
      });

      const open = `key = 'it''s' AND value_utf8 IN ('open', '"open"')`;
      const notLate = `key = 'note' AND (LOWER(value_utf8) NOT LIKE '%late%' OR value_utf8 IS NULL)`;
      expect(idsOf(query)).toEqual([
        'virtual-objects/objects-with-state',
        'virtual-objects/queues',
      ]);
      expect(sqlOf(query)['virtual-objects/objects-with-state'])
        .toBe(`SELECT lock_name, scope
    FROM (
      SELECT concat(service_name, '/', service_key) AS lock_name, scope, CASE WHEN ${open} THEN 2 ELSE 0 END + CASE WHEN ${notLate} THEN 4 ELSE 0 END AS source
      FROM state
      WHERE service_name IN ('Bob''s')
        AND ((${open}) OR (${notLate}))
      AND LOWER(service_key) LIKE '%a\\%%'
    )
    GROUP BY lock_name, scope
    HAVING BIT_OR(source) = 6
    LIMIT 5001`);
      expect(sqlOf(query)['virtual-objects/queues']).toContain(
        queues({
          services: "'Bob''s'",
          conditions: `
        AND ((scope IS NULL AND lock_name IN ('Bob''s/old', 'Bob''s/50%')) OR (scope = 'eu' AND lock_name IN ('Bob''s/50%')))
      AND LOWER(SUBSTR(lock_name, STRPOS(lock_name, '/') + 1)) LIKE '%a\\%%'`,
        }),
      );
      expect(await response.json()).toEqual({
        rows: [
          expect.objectContaining({ key: '50%', status: 'idle' }),
          {
            service: "Bob's",
            key: '50%',
            scope: 'eu',
            status: 'idle',
            inbox: 0,
            isPastRetention: true,
          },
          {
            service: "Bob's",
            key: 'old',
            status: 'idle',
            inbox: 0,
            isPastRetention: true,
          },
        ],
      });
    });

    it.each([
      [1_000, 'AND (scope IS NULL AND lock_name IN ('],
      [1_001, 'AND CASE WHEN (scope IS NULL AND lock_name IN ('],
    ])('looks up %i objects by name', async (numObjects, condition) => {
      const { context, query } = createContext({
        'virtual-objects/objects-with-state': manyObjects(numObjects),
      });

      await listVirtualObjectInstances.call(context, {
        services: ['Cart'],
        status: 'running',
        stateFilters: [stateFilter('status', 'open')],
      });

      expect(sqlOf(query)['virtual-objects/queues']).toContain(condition);
      expect(idsOf(query)).not.toContain('virtual-objects/instances');
    });

    it('matches exact scope and lock name pairs across many scopes', async () => {
      const scoped = Array.from({ length: 3_200 }, (_, index) =>
        object(`acme.Cart/item'${index % 2}`, `tenant.${index}`),
      );
      const { context, query } = createContext({
        'virtual-objects/objects-with-state': [
          object('acme.Cart/a'),
          ...scoped,
        ],
      });

      await listVirtualObjectInstances.call(context, {
        services: ['acme.Cart'],
        status: 'idle',
        stateFilters: [stateFilter('status', 'open')],
      });

      const pairs = scoped
        .map(
          (_, index) => `('tenant.${index}', 'acme.Cart/item''${index % 2}')`,
        )
        .join(', ');
      const condition = `CASE WHEN ((scope IS NULL AND lock_name IN ('acme.Cart/a')) OR (scope, lock_name) IN (${pairs})) THEN 1 ELSE 0 END = 1`;
      expect(sqlOf(query)['virtual-objects/queues']).toContain(
        vqueueRowsWithoutHolders({
          services: "'acme.Cart'",
          columns: ', limit_key',
          conditions: `\n        AND ${condition}`,
        }),
      );
      expect(sqlOf(query)['virtual-objects/retained-objects'])
        .toBe(`SELECT lock_name, scope
    FROM sys_vqueue_meta
    WHERE num_inbox + num_running + num_suspended + num_paused + num_finished > 0
      AND ${condition}`);
    });

    it.each([
      [1, 51],
      [51, 1],
      [10, 6],
    ])(
      'bounds the sample lookup across %i services and %i scopes',
      async (numServices, numScopes) => {
        const services = Array.from(
          { length: numServices },
          (_, i) => `acme.Cart${i}`,
        );
        const scopes = Array.from(
          { length: numScopes },
          (_, i) => `tenant.${i}`,
        );
        const { context, query } = createContext({
          'virtual-objects/objects-with-state': manyObjects(5_001),
          'virtual-objects/queues': services.flatMap((service) =>
            scopes.map((scope) => instanceRow(`${service}/item`, { scope })),
          ),
        });

        await listVirtualObjectInstances.call(context, {
          services,
          stateFilters: [stateFilter('status', 'open')],
        });

        const pairs = services.flatMap((name) =>
          scopes.map((scope) => `('${scope}', '${name}/item')`),
        );
        expect(sqlOf(query)['virtual-objects/sample-with-state'])
          .toBe(`SELECT lock_name, scope
    FROM (
      SELECT concat(service_name, '/', service_key) AS lock_name, scope, 2 AS source
      FROM state
      WHERE service_name IN (${services.map((name) => `'${name}'`).join(', ')})
        AND key = 'status' AND value_utf8 IN ('open', '"open"')
        AND service_key IN ('item')
          AND (scope, concat(service_name, '/', service_key)) IN (${pairs.join(', ')})
    )
    GROUP BY lock_name, scope`);
      },
    );

    it('stops when no object matches', async () => {
      const { context, query } = createContext({});

      const response = await listVirtualObjectInstances.call(context, {
        services: ['Cart'],
        stateFilters: [stateFilter('status', 'open')],
      });

      expect(await response.json()).toEqual({ rows: [] });
      expect(idsOf(query)).toEqual(['virtual-objects/objects-with-state']);
    });

    const listWithManyMatches = async (numMatches: number) => {
      const instances = manyObjects(1_000).map(({ lock_name }) =>
        instanceRow(lock_name),
      );
      const { context, query } = createContext({
        'virtual-objects/objects-with-state': manyObjects(5_001),
        'virtual-objects/queues': instances,
        'virtual-objects/sample-with-state': manyObjects(numMatches),
        'virtual-objects/instances': instances.slice(0, 251),
      });
      const response = await listVirtualObjectInstances.call(context, {
        services: ['Cart'],
        stateFilters: [stateFilter('status', 'open')],
      });
      return { body: await response.json(), query };
    };

    it.each([
      [50, 50, '999'],
      [300, 250, '249'],
    ])(
      'takes %i matches from the first 1,000 instances',
      async (numMatches, numRows, lastKey) => {
        const { body, query } = await listWithManyMatches(numMatches);

        expect(sqlOf(query)['virtual-objects/queues']).toMatch(/LIMIT 1000$/);
        expect(sqlOf(query)['virtual-objects/sample-with-state']).toContain(
          "AND service_key IN ('0', '1', ",
        );
        expect(idsOf(query)).not.toContain('virtual-objects/instances');
        expect(body.rows).toHaveLength(numRows);
        expect(body.nextCursor).toMatchObject({ key: lastKey });
      },
    );

    it('reads every object when the first 1,000 have few matches', async () => {
      const { body, query } = await listWithManyMatches(49);

      expect(sqlOf(query)['virtual-objects/instances']).toContain(
        `${grouped(`${vqueueRows({ services: "'Cart'", columns: ', 1 AS source' })}
      UNION ALL
      SELECT concat(service_name, '/', service_key) AS lock_name, scope, NULL AS status_rank, 0 AS inbox, NULL AS last_enqueued_at, 2 AS source
      FROM state
      WHERE service_name IN ('Cart')
        AND key = 'status' AND value_utf8 IN ('open', '"open"')`)}
      HAVING BIT_OR(source) = 3`,
      );
      expect(body.rows).toHaveLength(250);
    });
  });

  describe('instances past retention', () => {
    const STATE_OBJECTS = `SELECT lock_name, scope
    FROM (
      SELECT concat(service_name, '/', service_key) AS lock_name, scope, 2 AS source
      FROM state
      WHERE service_name IN ('Cart')
    )
    GROUP BY lock_name, scope`;
    const keysOf = ({ rows }: { rows: { key: string }[] }) =>
      rows.map(({ key }) => key);

    it('come after every other instance, from one read of the state', async () => {
      const { context, query } = createContext({
        'virtual-objects/queues': [instanceRow('Cart/2')],
        'virtual-objects/first-objects-with-state': manyObjects(252),
      });

      const body = await (
        await listVirtualObjectInstances.call(context, {
          services: ['Cart'],
          sort: { field: 'last_enqueued_at', order: 'ASC' },
        })
      ).json();

      expect(sqlOf(query)['virtual-objects/first-objects-with-state'])
        .toBe(`${STATE_OBJECTS}
    ORDER BY lock_name ASC, scope ASC NULLS FIRST
    LIMIT 251`);
      expect(keysOf(body).slice(0, 4)).toEqual(['2', '0', '1', '3']);
      expect(body.rows).toHaveLength(250);
      expect(body.nextCursor).toEqual({
        service: 'Cart',
        key: '249',
        inbox: 0,
        isPastRetention: true,
      });
    });

    it('are looked up by name when only some instances are known', async () => {
      const { context, query } = createContext({
        'virtual-objects/queues': [instanceRow('Cart/2')],
        'virtual-objects/objects-with-state': manyObjects(4),
        'virtual-objects/retained-objects': [
          object('Cart/2'),
          object('Cart/3'),
        ],
      });

      const body = await (
        await listVirtualObjectInstances.call(context, {
          services: ['Cart'],
          status: 'idle',
        })
      ).json();

      expect(sqlOf(query)).toMatchObject({
        'virtual-objects/objects-with-state': `${STATE_OBJECTS}\n    LIMIT 5001`,
        'virtual-objects/retained-objects': `SELECT lock_name, scope
    FROM sys_vqueue_meta
    WHERE num_inbox + num_running + num_suspended + num_paused + num_finished > 0
      AND (scope IS NULL AND lock_name IN ('Cart/0', 'Cart/1', 'Cart/2', 'Cart/3'))`,
      });
      expect(keysOf(body)).toEqual(['2', '0', '1']);
    });

    it.each([
      [{}, 'scope IS NOT NULL'],
      [{ scope: 'eu' }, "scope > 'eu'"],
    ])('continue after the cursor %o', async (scope, afterScope) => {
      const { context, query } = createContext({
        'virtual-objects/objects-with-state': manyObjects(5_001),
        'virtual-objects/past-retention': manyObjects(2),
      });

      const body = await (
        await listVirtualObjectInstances.call(context, {
          services: ['Cart'],
          cursor: {
            service: 'Cart',
            key: "o'1",
            ...scope,
            inbox: 0,
            isPastRetention: true,
          },
        })
      ).json();

      const after = (lockName: string) =>
        `\n        AND (${lockName} > 'Cart/o''1' OR (${lockName} = 'Cart/o''1' AND ${afterScope}))`;
      const stateAfter = after("concat(service_name, '/', service_key)");
      expect(idsOf(query)).toEqual([
        'virtual-objects/objects-with-state',
        'virtual-objects/past-retention',
      ]);
      expect(sqlOf(query)['virtual-objects/objects-with-state']).toContain(
        stateAfter,
      );
      expect(sqlOf(query)['virtual-objects/past-retention'])
        .toBe(`SELECT lock_name, scope
    FROM (
      SELECT lock_name, scope, 1 AS source
      FROM sys_vqueue_meta
      WHERE service_name IN ('Cart')
        AND lock_name IS NOT NULL
        AND num_inbox + num_running + num_suspended + num_paused + num_finished > 0${after('lock_name')}
      UNION ALL
      SELECT concat(service_name, '/', service_key) AS lock_name, scope, 2 AS source
      FROM state
      WHERE service_name IN ('Cart')${stateAfter}
    )
    GROUP BY lock_name, scope
    HAVING BIT_OR(source) = 2
    ORDER BY lock_name ASC, scope ASC NULLS FIRST
    LIMIT 251`);
      expect(keysOf(body)).toEqual(['0', '1']);
      expect(body.nextCursor).toBeUndefined();
    });

    it('are not listed for a busy status', async () => {
      const { context, query } = createContext({});

      await listVirtualObjectInstances.call(context, {
        services: ['Cart'],
        status: 'running',
      });

      expect(idsOf(query)).toEqual(['virtual-objects/queues']);
    });

    it('can fail without hiding the other instances', async () => {
      const failed = new Error('Out of memory');
      const list = (rows: Record<string, unknown>[]) =>
        listVirtualObjectInstances.call(
          createContext({
            'virtual-objects/queues': rows,
            'virtual-objects/first-objects-with-state': failed,
          }).context,
          { services: ['Cart'] },
        );

      expect(await (await list([instanceRow('Cart/1')])).json()).toMatchObject({
        rows: [{ key: '1' }],
        isIncomplete: true,
      });
      await expect(list([])).rejects.toThrow(failed);
    });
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
      { field: 'inbox', order: 'DESC' } as const,
      { service: 'Cart', key: '9', scope: 'eu', inbox: 3 },
      `(inbox < 3 OR (inbox = 3 AND (lock_name > 'Cart/9' OR (lock_name = 'Cart/9' AND scope > 'eu'))) OR inbox IS NULL)`,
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

    expect(sqlOf(query)['virtual-objects/queues']).toContain(
      `)\n    WHERE limit_key IS NOT NULL OR (${condition})\n    ORDER BY limit_key IS NULL ASC, ${sort.field} ${sort.order} NULLS LAST`,
    );
  });

  it('returns a cursor only when more instances exist', async () => {
    const rows = Array.from({ length: 251 }, (_, index) =>
      instanceRow(`Cart/${index}`, { inbox: 251 - index }),
    );
    const { context } = createContext({ 'virtual-objects/queues': rows });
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
        createContext({ 'virtual-objects/queues': rows.slice(0, 250) }).context,
        { services: ['Cart'] },
      )
    ).json();
    expect(last.rows).toHaveLength(250);
    expect(last.nextCursor).toBeUndefined();
  });

  it('joins the lock holders that wait in the inbox in the same query', async () => {
    const queuesSql = async (features: Set<string>) => {
      const { context, query } = createContext({}, features);
      await listVirtualObjectInstances.call(context, { services: ['Cart'] });
      return sqlOf(query)['virtual-objects/queues'];
    };
    const withoutTargetColumns = await queuesSql(new Set());
    const onV2 = await queuesSql(new Set([QUERY_ENGINE_V2_DEFAULT_FEATURE]));

    expect(withoutTargetColumns).toContain(
      "FROM (SELECT id AS holder_queue_id, MAX(CASE WHEN status = 'backing-off' THEN 1 ELSE 0 END) AS holder_backs_off FROM sys_vqueues WHERE stage = 'inbox' AND has_lock = true GROUP BY id)",
    );
    expect(onV2).toContain(
      "FROM (SELECT vqueue_id AS holder_queue_id, MAX(CASE WHEN status = 'backing-off' THEN 1 ELSE 0 END) AS holder_backs_off FROM sys_vqueue_entry_status WHERE stage = 'inbox' AND has_lock = true GROUP BY vqueue_id)",
    );
    expect(withoutTargetColumns).not.toMatch(/\bIN \(SELECT/);
    expect(withoutTargetColumns).toContain('UNNEST(RANGE(0))');
    expect(onV2).not.toContain('UNNEST');
  });

  it.each([
    ['idle', 0],
    ['suspended', 2],
    ['paused', 3],
    ['running', 5],
  ] as const)(
    'finds %s instances without the lock holders',
    async (status, rank) => {
      const { context, query } = createContext({
        'virtual-objects/queues': [
          { ...instanceRow('Cart/1', { scope: 'eu' }), limit_key: 'gold' },
        ],
      });
      await listVirtualObjectInstances.call(context, {
        services: ['Cart'],
        status,
      });

      const rows = { services: "'Cart'" };
      const order =
        'last_enqueued_at DESC NULLS LAST, lock_name ASC, scope ASC NULLS FIRST\n    LIMIT 251';
      expect(sqlOf(query)).toMatchObject({
        'virtual-objects/queues': `SELECT *
    FROM (
    ${vqueueRowsWithoutHolders({ ...rows, columns: ', limit_key' })}
    )
    WHERE limit_key IS NOT NULL OR (status_rank = ${rank})
    ORDER BY limit_key IS NULL ASC, ${order}`,
        'virtual-objects/instances': `SELECT *
    FROM (
    ${unfiltered(rows, vqueueRowsWithoutHolders)}
    )
    WHERE status_rank = ${rank}
    ORDER BY ${order}`,
      });
    },
  );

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
    const ascendingInbox = await listVirtualObjectInstances.call(context, {
      services: ['Cart'],
      sort: { field: 'inbox', order: 'ASC' },
    });

    expect([badFilter.status, await badFilter.text()]).toEqual([
      400,
      'Unsupported filter field: status',
    ]);
    expect([badSort.status, await badSort.text()]).toEqual([
      400,
      'Unsupported sort field: lock_name',
    ]);
    expect([ascendingInbox.status, await ascendingInbox.text()]).toEqual([
      400,
      'The inbox sorts only in descending order',
    ]);
  });
});
