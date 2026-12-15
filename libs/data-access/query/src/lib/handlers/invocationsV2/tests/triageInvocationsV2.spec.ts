import type { components } from '@restate/data-access-admin-api-spec';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { TriageRequest } from '../triageInvocationsV2.js';
import { createInvocationV2QueryTestHarness } from './testUtils.js';

const path = '/v2/invocations/triage';
const features = [
  'indexes',
  'query_engine_v2_default',
  'query_engine.stats_tables',
];
const headers = (enabled = features) => ({
  'content-type': 'application/json',
  'x-restate-features': enabled.join(','),
});
const now = '2026-01-02T00:03:48.750Z';
const earlier = '2026-01-01T23:40:00.000Z';
const later = '2026-01-02T00:02:00.000Z';
const future = '2026-01-02T00:03:48.751Z';
const entryColumns =
  'entry_id, canonical_id, status, transitioned_at, scope, target_service_key, deployment';
const inboxSql = `SELECT ${entryColumns}, vqueue_id, target_service_name, next_at FROM sys_vqueue_entry_status WHERE stage = 'inbox' AND entry_kind = 'invocation' LIMIT 501`;
const inbox = { check: 'inbox', blockers: true } as const;
const examples = {
  check: 'examples',
  service: "Pay'ments",
  handler: "ca'pture",
  status: 'paused',
} as const;

const entry = (id: string, status = 'paused') => ({
  entry_id: id,
  canonical_id: id + '_42',
  status,
  transitioned_at: earlier,
  deployment: 'dp_old',
});
const waiting = (id: string, queue = 'vq_a', nextAt = earlier) => ({
  ...entry(id, 'new'),
  vqueue_id: queue,
  target_service_name: 'Ledger',
  target_service_key: "bank's",
  next_at: nextAt,
});
const blocker = (id: string, head: string, scope?: string) => ({
  id,
  head_entry_id: head,
  blocked_on: 'lock',
  blocked_on_json: JSON.stringify({
    resource: 'lock',
    lock_name: "Ledger/bank's",
    scope,
  }),
});
const queryNames = () =>
  vi
    .mocked(fetch)
    .mock.calls.map(([request]) =>
      new URL((request as Request).url).searchParams.get('name'),
    );

describe('POST /query/v2/invocations/triage', () => {
  const { post, setResponder, sql } = createInvocationV2QueryTestHarness();
  async function check(body: TriageRequest) {
    const response = await post(path, body, headers());
    expect(response.status).toBe(200);
    return (await response.json()) as components['schemas']['TriageResponse'];
  }

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(now));
  });

  it.each(features)(
    'rejects a server missing %s before querying',
    async (missing) => {
      const enabled = features.filter((f) => f !== missing);
      const response = await post(
        path,
        { check: 'services' },
        headers([...enabled, 'indexes_v1', 'track_status_gauges']),
      );
      expect(response.status).toBe(400);
      expect(sql).toEqual([]);
    },
  );

  it.each([
    [
      'services',
      20000,
      "SELECT service_name, handler, stage, status, num_entries FROM sys_service_stats WHERE kind = 'invocation' LIMIT 20001",
    ],
    [
      'deployments',
      20001,
      "SELECT deployment_id, service_name, stage, status, num_entries FROM sys_deployment_stats WHERE stage IN ('inbox', 'running', 'suspended', 'paused') LIMIT 20001",
    ],
  ] as const)(
    'reports truncation only on overflow of %s',
    async (kind, count, statement) => {
      setResponder(() =>
        Array.from({ length: count }, (_, i) => ({
          service_name: 'svc_' + i,
          num_entries: 1,
        })),
      );
      const result = await check({ check: kind });
      expect(sql).toEqual([statement]);
      expect(queryNames()).toEqual(['triage/' + kind]);
      expect(result.partial).toBe(count > 20000);
      expect(result.stats).toHaveLength(20000);
      expect(result.stats?.at(-1)?.service_name).toBe('svc_19999');
    },
  );

  it.each([2000, 2001])(
    'reads the last 60 complete minutes across midnight with %i results',
    async (n) => {
      setResponder(() =>
        Array.from({ length: n }, (_, i) => ({
          entry_id: 'inv_' + i,
          target_service_name: 'Payments',
          target_handler_name: 'charge',
          status: 'failed',
          transitioned_at: earlier,
          deployment: 'dp_old',
        })),
      );
      const result = await check({ check: 'recent' });
      expect(sql).toEqual([
        "SELECT entry_id, target_service_name, target_handler_name, status, transitioned_at, deployment FROM sys_vqueue_entry_status WHERE stage = 'finished' AND transitioned_at >= TIMESTAMP '2026-01-01T23:03:00.000Z' AND transitioned_at < TIMESTAMP '2026-01-02T00:03:00.000Z' AND entry_kind = 'invocation' ORDER BY transitioned_at DESC LIMIT 2001",
      ]);
      expect(queryNames()).toEqual(['triage/recent']);
      expect(result.end).toBe('2026-01-02T00:03:00.000Z');
      expect(result.partial).toBe(n === 2001);
      expect(result.results).toHaveLength(2000);
      expect(result.results?.at(-1)).toMatchObject({
        entry_id: 'inv_1999',
        deployment: 'dp_old',
      });
    },
  );

  it('orders by the later of transition and next run, includes the exact cutoff and omits future-only queues', async () => {
    setResponder(() => [
      waiting('inv_now', 'vq_a', now),
      { ...waiting('inv_transition'), transitioned_at: later },
      waiting('inv_old'),
      ...Array.from({ length: 7 }, (_, i) =>
        waiting('inv_' + i, 'vq_a', future),
      ),
      waiting('inv_other', 'vq_b', future),
    ]);
    const result = await check({ ...inbox, blockers: false });
    expect(sql).toEqual([inboxSql]);
    expect(result).toMatchObject({
      partial: false,
      end: now,
      blockersUnavailable: true,
      queues: [
        {
          id: 'vq_a',
          service: 'Ledger',
          key: "bank's",
          future: 7,
          due: [
            { entry_id: 'inv_old', dueAt: earlier },
            { entry_id: 'inv_transition', dueAt: later },
            { entry_id: 'inv_now', dueAt: now },
          ],
        },
      ],
    });
  });

  it('matches lock owners by scope and name, ignores stale queue heads and looks up exact holder IDs', async () => {
    const scoped = { ...entry('inv_s'), scope: 'tenant' };
    const global = entry('inv_g', 'suspended');
    setResponder((statement) => {
      if (statement.includes('FROM sys_scheduler'))
        return [
          blocker('vq_a', 'inv_a', 'tenant'),
          blocker('vq_b', 'inv_b'),
          blocker('vq_c', 'inv_gone'),
          {
            id: 'vq_d',
            head_entry_id: 'inv_d',
            blocked_on: 'invoker-concurrency',
          },
        ];
      if (statement.includes('FROM sys_locks'))
        return [
          {
            scope: 'wrong',
            lock_name: "Ledger/bank's",
            acquired_by: 'inv_wrong',
          },
          {
            scope: null,
            lock_name: "Ledger/bank's",
            acquired_by: 'inv_g',
            acquired_at: earlier,
          },
          {
            scope: 'tenant',
            lock_name: "Ledger/bank's",
            acquired_by: 'inv_s',
            acquired_at: later,
          },
        ];
      if (statement.includes('WHERE entry_id IN'))
        return [global, scoped].map((row) => ({
          ...row,
          has_lock: true,
          entry_kind: 'invocation',
        }));
      return [
        { ...waiting('inv_a'), scope: 'tenant' },
        waiting('inv_b', 'vq_b'),
        waiting('inv_c', 'vq_c'),
        waiting('inv_d', 'vq_d'),
      ];
    });
    const result = await check(inbox);
    expect(sql).toEqual([
      inboxSql,
      "SELECT id, head_entry_id, blocked_on, blocked_on_json FROM sys_scheduler WHERE id IN ('vq_a', 'vq_b', 'vq_c', 'vq_d') AND status = 'blocked' LIMIT 50",
      "SELECT scope, lock_name, acquired_at, acquired_by FROM sys_locks WHERE lock_name IN ('Ledger/bank''s') LIMIT 101",
      `SELECT ${entryColumns}, has_lock, entry_kind FROM sys_vqueue_entry_status WHERE entry_id IN ('inv_s', 'inv_g')`,
    ]);
    expect(queryNames()).toEqual([
      'triage/inbox',
      'triage/blocked',
      'triage/locks',
      'triage/entries',
    ]);
    expect(result.queues).toMatchObject([
      {
        id: 'vq_a',
        scope: 'tenant',
        head: 'inv_a',
        blockedOn: 'lock',
        acquiredAt: later,
        holder: scoped,
      },
      {
        id: 'vq_b',
        head: 'inv_b',
        blockedOn: 'lock',
        acquiredAt: earlier,
        holder: global,
      },
      { id: 'vq_c' },
      { id: 'vq_d', head: 'inv_d', blockedOn: 'invoker-concurrency' },
    ]);
    expect(result.queues?.[2]).not.toHaveProperty('blockedOn');
    expect(result).not.toHaveProperty('blockersUnavailable');
  });

  it.each([500, 501])(
    'handles the inbox sentinel with %i rows before filtering future work',
    async (n) => {
      setResponder((statement) =>
        statement.includes('FROM sys_scheduler')
          ? []
          : Array.from({ length: n }, (_, i) =>
              waiting('inv_' + i, 'vq_a', i ? future : earlier),
            ),
      );
      const result = await check(inbox);
      expect(result.partial).toBe(n > 500);
      expect(result.queues).toMatchObject([
        { future: 499, due: [{ entry_id: 'inv_0' }] },
      ]);
      expect(queryNames()).toEqual(
        n > 500 ? ['triage/inbox'] : ['triage/inbox', 'triage/blocked'],
      );
      if (n > 500) expect(result.blockersUnavailable).toBe(true);
    },
  );

  it('keeps the known queues when a timestamp is invalid', async () => {
    setResponder(() => [
      waiting('inv_a'),
      waiting('inv_bad', 'vq_a', 'not-a-time'),
    ]);
    expect(await check(inbox)).toMatchObject({
      partial: true,
      blockersUnavailable: true,
      queues: [{ future: 0, due: [{ entry_id: 'inv_a' }] }],
    });
    expect(sql).toEqual([inboxSql]);
  });

  it.each([50, 51])('bounds blocker lookups with %i due queues', async (n) => {
    setResponder((statement) =>
      statement.includes('FROM sys_scheduler')
        ? []
        : Array.from({ length: n }, (_, i) => waiting('inv_' + i, 'vq_' + i)),
    );
    const result = await check(inbox);
    expect(result.queues).toHaveLength(n);
    expect(result.partial).toBe(false);
    expect(Boolean(result.blockersUnavailable)).toBe(n > 50);
    expect(queryNames()).toEqual(
      n > 50 ? ['triage/inbox'] : ['triage/inbox', 'triage/blocked'],
    );
  });

  it('returns an error when the inbox itself is unavailable', async () => {
    setResponder(() => {
      throw new Error('inbox unavailable');
    });
    const response = await post(path, inbox, headers());
    expect(response.status).toBe(500);
    expect(sql).toEqual([inboxSql]);
  });

  it.each(['scheduler failure', 'truncated locks', 'bad lock JSON'])(
    'keeps the due work on %s',
    async (failure) => {
      setResponder((statement) => {
        if (statement.includes('FROM sys_scheduler')) {
          if (failure === 'scheduler failure') throw new Error('unavailable');
          if (failure === 'bad lock JSON')
            return [{ ...blocker('vq_a', 'inv_a'), blocked_on_json: '{' }];
          return [blocker('vq_a', 'inv_a')];
        }
        if (statement.includes('FROM sys_locks'))
          return Array.from({ length: 101 }, (_, i) => ({
            scope: 'other_' + i,
            lock_name: "Ledger/bank's",
            acquired_by: 'inv_other_' + i,
          }));
        return [waiting('inv_a')];
      });
      const result = await check(inbox);
      expect(result).toMatchObject({
        partial: false,
        blockersUnavailable: true,
        queues: [{ due: [{ entry_id: 'inv_a' }] }],
      });
      expect(result.queues?.[0]).not.toHaveProperty('holder');
    },
  );

  it.each([
    { entry_kind: 'state-mutation', has_lock: true },
    { entry_kind: 'invocation', has_lock: false },
  ])(
    'does not present a stale or non-invocation holder with %o',
    async (fields) => {
      setResponder((statement) => {
        if (statement.includes('FROM sys_scheduler'))
          return [blocker('vq_a', 'inv_a')];
        if (statement.includes('FROM sys_locks'))
          return [{ lock_name: "Ledger/bank's", acquired_by: 'inv_holder' }];
        if (statement.includes('WHERE entry_id IN'))
          return [{ ...entry('inv_holder'), ...fields }];
        return [waiting('inv_a')];
      });
      const data = await check(inbox);
      expect(data.blockersUnavailable).toBe(true);
      expect(data.queues?.[0]?.holder).toBeUndefined();
    },
  );

  it('omits reasons when a larger pause history could hide a newer message', async () => {
    setResponder((statement) =>
      statement.includes('FROM sys_journal_events')
        ? Array.from({ length: 51 }, () => ({ id: 'inv_0', reason: 'old' }))
        : [entry('inv_0')],
    );
    const data = await check(examples);
    expect(data.reasonsUnavailable).toBe(true);
    expect(data.entries?.[0]?.reason).toBeUndefined();
  });

  it('quotes the target and only reads pause events for the first five of 50 examples', async () => {
    setResponder((statement) =>
      statement.includes('FROM sys_journal_events')
        ? [
            { id: 'inv_3', reason: 'b'.repeat(320), appended_at: now },
            { id: 'inv_0', reason: 'previous', appended_at: earlier },
            { id: 'inv_0', reason: 'address missing', appended_at: later },
            { id: 'inv_1', reason: 'obsolete', appended_at: earlier },
            { id: 'inv_1', appended_at: later },
          ]
        : Array.from({ length: 51 }, (_, i) => entry('inv_' + i)),
    );
    const result = await check(examples);
    expect(sql).toEqual([
      `SELECT ${entryColumns} FROM sys_vqueue_entry_status WHERE status = 'paused' AND target_service_name = 'Pay''ments' AND target_handler_name = 'ca''pture' AND entry_kind = 'invocation' LIMIT 51`,
      "SELECT id, appended_at, after_journal_entry_index, LEFT(json_get_str(event_json, 'last_failure', 'error_message'), 300) AS reason FROM sys_journal_events WHERE id IN ('inv_0', 'inv_1', 'inv_2', 'inv_3', 'inv_4') AND event_type = 'Paused' LIMIT 51",
    ]);
    expect(queryNames()).toEqual(['triage/examples', 'triage/reasons']);
    expect(result.partial).toBe(true);
    expect(result.entries).toHaveLength(50);
    expect(result.entries?.[0]?.reason).toBe('address missing');
    expect(result.entries?.[1]).not.toHaveProperty('reason');
    expect(result.entries?.[3]?.reason).toBe('b'.repeat(300));
    expect(result.entries?.at(-1)?.entry_id).toBe('inv_49');
  });

  it('keeps paused entries when events are unavailable', async () => {
    setResponder((statement) => {
      if (statement.includes('FROM sys_journal_events'))
        throw new Error('unavailable');
      return [entry('inv_1')];
    });
    expect(await check(examples)).toEqual({
      partial: false,
      entries: [entry('inv_1')],
      reasonsUnavailable: true,
    });
  });

  it('does not request pause events for backoffs or an empty selection', async () => {
    const backoffs = Array.from({ length: 50 }, (_, i) =>
      entry('inv_' + i, 'backing-off'),
    );
    setResponder((statement) =>
      statement.includes("status = 'backing-off'") ? backoffs : [],
    );
    expect(await check({ ...examples, status: 'backing-off' })).toEqual({
      partial: false,
      entries: backoffs,
    });
    expect(await check(examples)).toEqual({ partial: false, entries: [] });
    expect(queryNames()).toEqual(['triage/examples', 'triage/examples']);
  });

  it.each([0, 51])('rejects a watch of %i IDs without querying', async (n) => {
    const response = await post(
      path,
      { check: 'watch', ids: Array.from({ length: n }, (_, i) => 'inv_' + i) },
      headers(),
    );
    expect(response.status).toBe(400);
    expect(sql).toEqual([]);
  });

  it('rechecks up to 50 IDs, escaping quotes and preserving canonical IDs without filling in missing rows', async () => {
    const ids = Array.from({ length: 49 }, (_, i) => 'inv_' + i);
    const found = { ...entry('inv_3', 'succeeded'), canonical_id: 'inv_3_77' };
    setResponder(() => [found]);
    const result = await check({ check: 'watch', ids: [...ids, "inv_'last"] });
    expect(sql).toEqual([
      `SELECT ${entryColumns}, has_lock, entry_kind FROM sys_vqueue_entry_status WHERE entry_id IN (${ids.map((id) => "'" + id + "'").join(', ')}, 'inv_''last')`,
    ]);
    expect(queryNames()).toEqual(['triage/entries']);
    expect(result).toEqual({ partial: false, entries: [found] });
  });
});
