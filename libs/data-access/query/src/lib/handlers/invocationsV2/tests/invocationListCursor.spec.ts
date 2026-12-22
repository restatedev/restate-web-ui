import { describe, expect, it } from 'vitest';
import {
  nextInvocationListCursor,
  readUpToSortValue,
} from '../list/invocationListCursor.js';
import {
  createInvocationV2QueryTestHarness,
  rawInvocation,
} from './testUtils.js';

const AT = '2026-01-01T00:00:05.000Z';
const status = (value: string[]) => ({
  field: 'status',
  type: 'STRING_LIST',
  operation: 'IN',
  value,
});

describe('POST /query/v2/invocations after a cursor', () => {
  const { sql, post, setResponder } = createInvocationV2QueryTestHarness();

  it('reads VQueue entries up to the cursor and hydrates only new ids', async () => {
    setResponder((statement) => {
      if (statement.includes('FROM sys_vqueues v')) {
        return [{ id: 'inv_shown' }, { id: 'inv_b' }, { id: 'inv_a' }];
      }
      if (statement.includes('FROM sys_invocation i')) {
        return [
          rawInvocation('inv_a', { created_at: '2026-01-01T00:00:04.000Z' }),
          rawInvocation('inv_b', { created_at: AT }),
        ];
      }
      return ['inv_a', 'inv_b'].map((entry_id) => ({
        entry_id,
        stage: 'paused',
        status: 'paused',
      }));
    });

    const response = await post('/v2/invocations', {
      filters: [status(['paused'])],
      sort: { field: 'created_at', order: 'DESC' },
      after: { value: AT, ids: ['inv_shown'] },
    });
    const body = await response.json();

    expect(body.rows.map(({ id }: { id: string }) => id)).toEqual([
      'inv_b',
      'inv_a',
    ]);
    expect(body.next).toBeUndefined();
    expect(sql[0]).toMatchInlineSnapshot(`
      "SELECT
              v.entry_id AS id,
              v.created_at AS created_at
            FROM sys_vqueues v
            WHERE v.stage = 'paused'
              AND v.created_at <= '2026-01-01T00:00:05.000Z'
            ORDER BY v.created_at DESC NULLS LAST
            LIMIT 251"
    `);
    expect(
      sql.slice(1).map((statement) => statement.match(/IN \(([^)]*)\)/)?.[1]),
    ).toEqual(["'inv_b', 'inv_a'", "'inv_b', 'inv_a'", "'inv_b', 'inv_a'"]);
    expect(sql.at(-1)).toContain('FROM sys_journal_events');
  });

  it('keeps paging through rows that share one timestamp', async () => {
    const ids = Array.from({ length: 250 }, (_, index) => `inv_${index}`);
    setResponder((statement) => {
      if (statement.includes('FROM sys_vqueues v')) {
        return ['inv_shown', ...ids].map((id) => ({ id, created_at: AT }));
      }
      if (statement.includes('FROM sys_invocation i')) {
        return ids.map((id) => rawInvocation(id, { created_at: AT }));
      }
      return ids.map((entry_id) => ({
        entry_id,
        stage: 'paused',
        status: 'paused',
      }));
    });

    const response = await post('/v2/invocations', {
      filters: [status(['paused'])],
      sort: { field: 'created_at', order: 'DESC' },
      after: { value: AT, ids: ['inv_shown'] },
    });
    const body = await response.json();

    expect(sql[0]).toContain('LIMIT 251');
    expect(body.rows).toHaveLength(250);
    expect(body.isPartial).toBe(false);
    expect(body.next).toEqual({ value: AT, ids: ['inv_shown', ...ids] });
  });

  it('continues from the sort values the candidate query read', async () => {
    const ids = Array.from({ length: 250 }, (_, index) => `inv_${index}`);
    const readAt = (index: number) =>
      new Date(Date.UTC(2026, 0, 1, 0, 0, index)).toISOString();
    setResponder((statement) => {
      if (statement.includes('FROM sys_vqueues v')) {
        return ids.map((id, index) => ({ id, transitioned_at: readAt(index) }));
      }
      if (statement.includes('FROM sys_invocation i')) {
        return ids.map((id) => rawInvocation(id));
      }
      return ids.map((entry_id, index) => ({
        entry_id,
        stage: 'paused',
        status: 'paused',
        transitioned_at:
          index === 0 ? '2026-01-02T00:00:00.000Z' : readAt(index),
      }));
    });

    const response = await post('/v2/invocations', {
      filters: [status(['paused'])],
      sort: { field: 'transitioned_at', order: 'ASC' },
    });
    const body = await response.json();

    expect(body.rows.at(-1).id).toBe('inv_0');
    expect(body.next).toEqual({ value: readAt(249), ids: ['inv_249'] });
  });

  it('picks the page by the values the candidate query read', async () => {
    const ids = Array.from({ length: 300 }, (_, index) => `inv_${index}`);
    const readAt = (index: number) =>
      new Date(Date.UTC(2026, 0, 1) + (1000 - index) * 1000).toISOString();
    setResponder((statement) => {
      if (statement.includes('invocation_count')) {
        return [{ invocation_count: 300 }];
      }
      if (statement.includes('FROM sys_vqueues v')) {
        return ids.map((id, index) => ({ id, created_at: readAt(index) }));
      }
      if (statement.includes('FROM sys_invocation i')) {
        return ids.map((id, index) =>
          rawInvocation(id, {
            created_at:
              index === 299 ? '2027-01-01T00:00:00.000Z' : readAt(index),
          }),
        );
      }
      return ids.map((entry_id) => ({
        entry_id,
        stage: 'inbox',
        status: 'backing-off',
      }));
    });

    const response = await post('/v2/invocations', {
      filters: [
        status(['backing-off']),
        {
          field: 'target_handler_name',
          type: 'STRING_LIST',
          operation: 'IN',
          value: ['run'],
        },
      ],
      sort: { field: 'created_at', order: 'DESC' },
    });
    const body = await response.json();

    expect(body.rows).toHaveLength(250);
    expect(body.rows.map(({ id }: { id: string }) => id)).not.toContain(
      'inv_299',
    );
    expect(body.next).toEqual({ value: readAt(249), ids: ['inv_249'] });
  });

  it('bounds an id filter after hydration', async () => {
    setResponder((statement) => {
      if (statement.includes('FROM sys_invocation i')) {
        return [
          rawInvocation('inv_newer', {
            created_at: '2026-01-01T00:00:06.000Z',
          }),
          rawInvocation('inv_tie', { created_at: AT }),
          rawInvocation('inv_older', {
            created_at: '2026-01-01T00:00:04.000Z',
          }),
        ];
      }
      return [];
    });

    const response = await post('/v2/invocations', {
      filters: [
        {
          field: 'id',
          type: 'STRING_LIST',
          operation: 'IN',
          value: ['inv_newer', 'inv_shown', 'inv_tie', 'inv_older'],
        },
      ],
      sort: { field: 'created_at', order: 'DESC' },
      after: { value: AT, ids: ['inv_shown'] },
    });
    const body = await response.json();

    expect(body.rows.map(({ id }: { id: string }) => id)).toEqual([
      'inv_tie',
      'inv_older',
    ]);
    expect(body.next).toBeUndefined();
    expect(sql[0]).toContain(
      "WHERE i.id IN ('inv_newer', 'inv_tie', 'inv_older')",
    );
  });

  it('bounds invocation-status candidates in the requested direction', async () => {
    await post('/v2/invocations', {
      filters: [
        status(['failed']),
        {
          field: 'invoked_by',
          type: 'STRING',
          operation: 'EQUALS',
          value: 'ingress',
        },
      ],
      sort: { field: 'created_at', order: 'ASC' },
      after: { value: AT, ids: [] },
    });

    expect(sql).toMatchInlineSnapshot(`
      [
        "SELECT
              ss.id AS id,
              ss.created_at AS created_at
            FROM sys_invocation_status ss
            WHERE (ss.status = 'completed' AND ss.completion_result = 'failure' AND COALESCE(LOWER(ss.completion_failure), '') NOT IN ('[409] killed', '[409] canceled', '[409] cancelled'))
              AND ss.invoked_by = 'ingress'
              AND ss.created_at >= '2026-01-01T00:00:05.000Z'
            ORDER BY ss.created_at ASC NULLS LAST
            LIMIT 250",
      ]
    `);
  });

  it('ends a sampled page that read entries exactly', async () => {
    const ids = Array.from({ length: 251 }, (_, index) => `inv_${index}`);
    const readAt = (index: number) =>
      new Date(Date.UTC(2026, 0, 1, 0, 0, index)).toISOString();
    setResponder((statement) => {
      if (statement.includes('COUNT(1) AS queue_count')) {
        return [{ queue_count: 1 }];
      }
      if (statement.includes('FROM sys_vqueues v')) {
        return ids.map((id, index) => ({ id, transitioned_at: readAt(index) }));
      }
      if (statement.includes('FROM sys_invocation i')) {
        return ids.map((id) => rawInvocation(id));
      }
      return ids.map((entry_id, index) => ({
        entry_id,
        stage: 'paused',
        status: 'paused',
        transitioned_at: readAt(index),
      }));
    });

    const response = await post('/v2/invocations', {
      filters: [
        status(['paused']),
        {
          field: 'target_service_name',
          type: 'STRING_LIST',
          operation: 'IN',
          value: ['myService'],
        },
      ],
      sort: { field: 'transitioned_at', order: 'ASC' },
      mode: { type: 'sampled', sampleSize: 1000 },
    });
    const body = await response.json();

    expect(body).toMatchObject({ mode: 'exact', isPartial: false });
    expect(body.rows).toHaveLength(250);
    expect(body.next).toBeUndefined();
  });

  it('ends a sampled page read from the entry index', async () => {
    const ids = Array.from({ length: 251 }, (_, index) => `inv_${index}`);
    const readAt = (index: number) =>
      new Date(Date.UTC(2026, 0, 1, 0, 0, index)).toISOString();
    setResponder((statement) => {
      if (statement.includes('FROM _idx_entry_by_stage')) {
        return ids.map((entry_id, index) => ({
          entry_id,
          transitioned_at: readAt(index),
        }));
      }
      if (statement.includes('FROM sys_invocation i')) {
        return ids.map((id) => rawInvocation(id));
      }
      return ids.map((entry_id, index) => ({
        entry_id,
        stage: 'paused',
        status: 'paused',
        transitioned_at: readAt(index),
      }));
    });

    const response = await post(
      '/v2/invocations',
      {
        filters: [status(['paused'])],
        sort: { field: 'transitioned_at', order: 'ASC' },
        mode: { type: 'sampled', sampleSize: 1000 },
      },
      {
        'content-type': 'application/json',
        'x-restate-features': 'indexes_v1',
        'x-restate-ui-features': 'indexes_v1',
      },
    );
    const body = await response.json();

    expect(sql[0]).toContain('FROM _idx_entry_by_stage');
    expect(body).toMatchObject({ mode: 'exact' });
    expect(body.rows).toHaveLength(250);
    expect(body.next).toBeUndefined();
  });

  it('bounds the entries of the service semi-join', async () => {
    await post('/v2/invocations', {
      filters: [
        status(['paused']),
        {
          field: 'target_service_name',
          type: 'STRING_LIST',
          operation: 'IN',
          value: ['myService'],
        },
      ],
      sort: { field: 'transitioned_at', order: 'DESC' },
      after: { value: AT, ids: ['inv_shown'] },
    });

    expect(sql[0]).toMatchInlineSnapshot(`
      "SELECT
              v.entry_id AS id,
              v.transitioned_at AS transitioned_at
            FROM sys_vqueues v
            WHERE v.id IN (
              SELECT vm.id
              FROM sys_vqueue_meta vm
              WHERE vm.service_name IN ('myService')
                AND (vm.num_paused > 0)
              LIMIT 100000
            )
              AND v.stage = 'paused'
              AND v.transitioned_at <= '2026-01-01T00:00:05.000Z'
            ORDER BY v.transitioned_at DESC NULLS LAST
            LIMIT 251"
    `);
  });

  it('bounds the live entries of an invocation filter', async () => {
    await post('/v2/invocations', {
      filters: [
        status(['backing-off']),
        {
          field: 'target_handler_name',
          type: 'STRING_LIST',
          operation: 'IN',
          value: ['run'],
        },
      ],
      sort: { field: 'created_at', order: 'DESC' },
      after: { value: AT, ids: [] },
    });

    expect(sql).toMatchInlineSnapshot(`
      [
        "SELECT
              v.entry_id AS id,
              v.created_at AS created_at
            FROM sys_vqueues v
            WHERE v.stage = 'inbox'
              AND (v.stage = 'inbox' AND v.status IN ('backing-off'))
              AND v.entry_id IN (
                SELECT ss.id
                FROM sys_invocation_status ss
                WHERE ss.target_handler_name IN ('run')
                  AND ss.status <> 'completed'
                LIMIT 100000
              )
              AND v.created_at <= '2026-01-01T00:00:05.000Z'
            ORDER BY v.created_at DESC NULLS LAST
            LIMIT 250",
        "SELECT
              COUNT(1) AS invocation_count
            FROM (
              SELECT ss.id
              FROM sys_invocation_status ss
              WHERE ss.target_handler_name IN ('run')
                AND ss.status <> 'completed'
              LIMIT 100001
            ) limited_invocations",
      ]
    `);
  });

  it('bounds the entry index', async () => {
    await post(
      '/v2/invocations',
      {
        filters: [status(['paused'])],
        sort: { field: 'transitioned_at', order: 'DESC' },
        after: { value: AT, ids: ['inv_shown'] },
      },
      {
        'content-type': 'application/json',
        'x-restate-features': 'indexes_v1',
        'x-restate-ui-features': 'indexes_v1',
      },
    );

    expect(sql).toMatchInlineSnapshot(`
      [
        "SELECT entry_id, transitioned_at
      FROM _idx_entry_by_stage
      WHERE stage = 'paused'
        AND transitioned_at <= '2026-01-01T00:00:05.000Z'
      ORDER BY transitioned_at DESC
      LIMIT 251",
      ]
    `);
  });

  it('rejects a cursor without a sort, in sampled mode or without a timestamp', async () => {
    const responses = await Promise.all([
      post('/v2/invocations', { after: { value: AT, ids: [] } }),
      post('/v2/invocations', {
        sort: { field: 'created_at', order: 'DESC' },
        mode: { type: 'sampled' },
        after: { value: AT, ids: [] },
      }),
      post('/v2/invocations', {
        sort: { field: 'created_at', order: 'DESC' },
        after: { value: 'yesterday', ids: [] },
      }),
    ]);

    expect(
      await Promise.all(
        responses.map(async (response) => [
          response.status,
          (await response.json()).message,
        ]),
      ),
    ).toEqual([
      [400, 'after requires a sort and exact mode'],
      [400, 'after requires a sort and exact mode'],
      [400, 'after.value must be a timestamp'],
    ]);
    expect(sql).toEqual([]);
  });
});

describe('nextInvocationListCursor', () => {
  const sortValues = new Map([
    ['inv_a', '2026-01-01T00:00:05.000Z'],
    ['inv_b', '2026-01-01T00:00:04Z'],
    ['inv_c', '2026-01-01T00:00:04.000Z'],
    ['inv_d', '2026-01-01T00:00:04.000Z'],
    ['inv_dropped', '2026-01-01T00:00:03.000Z'],
  ]);
  const rows = ['inv_a', 'inv_b', 'inv_c', 'inv_d'].map((id) => ({ id }));

  it('continues after the last row shown, or where the sources stopped', () => {
    expect(
      nextInvocationListCursor({ rows, limit: 3, sortValues, order: 'DESC' }),
    ).toEqual({ value: '2026-01-01T00:00:04Z', ids: ['inv_b', 'inv_c'] });
    expect(
      nextInvocationListCursor({
        rows,
        limit: 4,
        sortValues,
        order: 'DESC',
        readUpTo: '2026-01-01T00:00:03.000Z',
      }),
    ).toEqual({ value: '2026-01-01T00:00:03.000Z', ids: ['inv_dropped'] });
    expect(
      nextInvocationListCursor({ rows, limit: 4, sortValues, order: 'DESC' }),
    ).toBeUndefined();
  });

  it('never continues past a source that stopped earlier', () => {
    expect(
      nextInvocationListCursor({
        rows,
        limit: 3,
        sortValues,
        order: 'DESC',
        readUpTo: '2026-01-01T00:00:05.000Z',
      }),
    ).toEqual({ value: '2026-01-01T00:00:05.000Z', ids: ['inv_a'] });
    expect(
      readUpToSortValue(
        [
          [
            { id: 'inv_a', created_at: '2026-01-01T00:00:05.000Z' },
            { id: 'inv_b', created_at: '2026-01-01T00:00:03.000Z' },
          ],
          [{ id: 'inv_c', created_at: '2026-01-01T00:00:04.000Z' }],
        ],
        { field: 'created_at', order: 'DESC' },
      ),
    ).toBe('2026-01-01T00:00:04.000Z');
  });
});
