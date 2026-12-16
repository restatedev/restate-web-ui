import { describe, expect, it } from 'vitest';
import {
  canInspect,
  compareWindows,
  count,
  getIssues,
  groupPins,
  matchWatch,
  summarize,
  titleFor,
  type Entry,
  type Queue,
  type Result,
  type Stat,
} from './triageModel';

const end = Date.parse('2026-01-02T00:15:00Z');
const stat = (
  stage: string,
  status: string,
  n: number,
  overrides: Partial<Stat> = {},
): Stat => ({
  service_name: 'Payments',
  handler: 'charge',
  stage,
  status,
  num_entries: n,
  ...overrides,
});
const entry = (id: string, status = 'backing-off'): Entry => ({
  entry_id: id,
  canonical_id: id + '_1',
  status,
  transitioned_at: new Date(end).toISOString(),
});
const completion = (
  offsetMs: number,
  status = 'succeeded',
  overrides: Partial<Result> = {},
): Result => ({
  entry_id: 'inv_' + offsetMs,
  target_service_name: 'Payments',
  target_handler_name: 'charge',
  status,
  transitioned_at: new Date(end + offsetMs).toISOString(),
  ...overrides,
});

describe('inspection budget', () => {
  it('counts all retained calls once, with separate open and overlapping inbox totals', () => {
    expect(
      summarize([
        stat('finished', 'failed', 2),
        stat('finished', 'succeeded', 100),
        stat('inbox', 'scheduled', 7),
        stat('inbox', 'new', 3),
        stat('inbox', 'backing-off', 4),
        stat('suspended', 'suspended', 5),
        stat('paused', 'paused', 6),
        stat('running', 'running', 1),
      ]),
    ).toEqual({
      retained: 128,
      open: 26,
      inbox: 14,
      scheduled: 7,
      retrying: 4,
      paused: 6,
    });
  });

  it.each([
    [10000, true],
    [10001, false],
  ] as const)(
    'checks the full retained population of %i including finished work',
    (total, expected) => {
      const stats = [
        stat('paused', 'paused', 1),
        stat('finished', 'succeeded', total - 1),
      ];
      expect(canInspect({ partial: false, stats }, true)).toBe(expected);
    },
  );

  it('distinguishes known empty stats from missing, partial and stale snapshots', () => {
    const empty = { partial: false, stats: [] };
    expect(canInspect(empty, true)).toBe(true);
    expect(canInspect(undefined, true)).toBe(false);
    expect(canInspect({ partial: false }, true)).toBe(false);
    expect(canInspect({ ...empty, partial: true }, true)).toBe(false);
    expect(canInspect(empty, false)).toBe(false);
  });
});

describe('current issues', () => {
  it('groups pins by deployment and service and keeps unpinned backoffs out of pin counts', () => {
    const rows = [
      stat('paused', 'paused', 2, { deployment_id: 'dp_old' }),
      stat('inbox', 'backing-off', 3, { deployment_id: 'dp_old' }),
      stat('suspended', 'suspended', 4, { deployment_id: 'dp_old' }),
      stat('paused', 'paused', 1, { deployment_id: 'dp_new' }),
      stat('running', 'running', 5, {
        service_name: 'Orders',
        deployment_id: 'dp_old',
      }),
      stat('inbox', 'backing-off', 30),
    ];
    expect(groupPins(rows)).toEqual([
      { id: 'dp_old', service: 'Payments', total: 9, paused: 2, retrying: 3 },
      { id: 'dp_old', service: 'Orders', total: 5, paused: 0, retrying: 0 },
      { id: 'dp_new', service: 'Payments', total: 1, paused: 1, retrying: 0 },
    ]);
    expect(summarize(rows).retrying).toBe(33);
  });

  it('distinguishes an unavailable registry from a successful empty registry', () => {
    const pins = groupPins([
      stat('suspended', 'suspended', 3, { deployment_id: 'dp_old' }),
    ]);
    expect(getIssues([], pins, undefined, [])).toEqual([]);
    expect(getIssues([], pins, new Map([['dp_old', {}]]), [])).toEqual([]);
    expect(getIssues([], pins, new Map(), [])).toMatchObject([
      { kind: 'missing', count: 3, pin: { id: 'dp_old', paused: 0 } },
    ]);
  });

  it('shows a paused holder, its missing pin and the due queue as overlapping signals', () => {
    const holder = { ...entry('inv_held', 'paused'), deployment: 'dp_old' };
    const queue: Queue = {
      id: 'vq_blocked',
      service: 'Ledger',
      key: 'acct-0',
      blockedOn: 'lock',
      holder,
      due: [
        entry('inv_a', 'new'),
        entry('inv_b', 'new'),
        entry('inv_c', 'new'),
      ],
      future: 7,
    };
    const pending: Queue = {
      id: 'vq_pending',
      service: 'Payouts',
      due: [entry('inv_unblocked', 'new')],
      future: 0,
    };
    const stats = [
      stat('inbox', 'backing-off', 75),
      stat('paused', 'paused', 1, {
        service_name: 'Ledger',
        handler: 'settle',
      }),
    ];
    const pins = groupPins([
      stat('paused', 'paused', 1, {
        service_name: 'Ledger',
        deployment_id: 'dp_old',
      }),
    ]);
    const issues = getIssues(stats, pins, new Map(), [pending, queue]);
    expect(
      issues.map((issue) => [issue.kind, titleFor(issue), issue.count]),
    ).toEqual([
      ['queue', 'Ledger / acct-0', 3],
      ['missing', 'Ledger', 1],
      ['paused', 'Ledger / settle', 1],
      ['queue', 'Payouts', 1],
      ['backing-off', 'Payments / charge', 75],
    ]);
    expect(issues[0]).toMatchObject({ queue: { holder, future: 7 } });
    expect(new Set(issues.map((issue) => issue.id)).size).toBe(issues.length);
  });

  it('combines only matching service, handler and status and skips zero or unnamed groups', () => {
    const stats = [
      stat('paused', 'paused', 2),
      stat('paused', 'paused', 3),
      stat('paused', 'paused', 1, { handler: 'refund' }),
      stat('paused', 'paused', 4, { service_name: 'Orders' }),
      stat('inbox', 'backing-off', 9),
      stat('paused', 'paused', 0, { handler: 'send' }),
      stat('paused', 'paused', 10, { handler: undefined }),
      stat('finished', 'failed', 42),
    ];
    expect(
      getIssues(stats, [], undefined, []).map((issue) => [
        titleFor(issue),
        issue.kind,
        issue.count,
      ]),
    ).toEqual([
      ['Payments / charge', 'paused', 5],
      ['Orders / charge', 'paused', 4],
      ['Payments / refund', 'paused', 1],
      ['Payments / charge', 'backing-off', 9],
    ]);
  });
});

describe('watch identity', () => {
  it('preserves selection order and follows only the selected invocation incarnations', () => {
    const first = entry('inv_a');
    const second = entry('inv_b', 'paused');
    const success = { ...first, status: 'succeeded', deployment: 'dp_new' };
    const failed = { ...second, status: 'failed' };
    expect(
      matchWatch(
        [first, second],
        [failed, entry('inv_new', 'succeeded'), success],
      ),
    ).toEqual([
      { original: first, entry: success, status: 'succeeded' },
      { original: second, entry: failed, status: 'failed' },
    ]);
  });

  it('keeps missing, replaced and unverifiable calls unknown even when a new one succeeded', () => {
    const missing = entry('inv_missing');
    const replaced = entry('inv_reused');
    const invalid = { ...entry('inv_invalid'), canonical_id: '' };
    const current = [
      { ...replaced, canonical_id: 'inv_reused_2', status: 'succeeded' },
      { ...invalid, status: 'succeeded' },
      { ...missing, entry_id: 'inv_different', status: 'succeeded' },
    ];
    const original = [missing, replaced, invalid];
    expect(matchWatch(original, current)).toEqual(
      original.map((row) => ({
        original: row,
        entry: undefined,
        status: 'unknown',
      })),
    );
  });
});

describe('retained results', () => {
  it('splits adjacent half-open windows across midnight and preserves unpinned results', () => {
    const previous = [
      completion(-3600000, 'failed', { deployment: 'dp_old' }),
      completion(-1800001),
    ];
    const latest = [
      completion(-1800000),
      completion(-1, 'failed', { deployment: 'dp_new' }),
    ];
    const rows = [
      completion(-3600001),
      ...previous,
      ...latest,
      completion(0),
      completion(1),
      completion(-15, 'failed', { transitioned_at: 'invalid' }),
    ];
    expect(compareWindows(rows, end)).toEqual([
      { service: 'Payments', handler: 'charge', previous, latest },
    ]);
  });

  it('ranks by latest failures then volume and keeps previous-only handlers with no fresh traffic', () => {
    const groups = compareWindows(
      [
        completion(-10, 'succeeded'),
        completion(-11, 'killed'),
        completion(-12, 'cancelled'),
        completion(-13, 'failed', { target_service_name: 'Orders' }),
        completion(-14, 'succeeded', { target_handler_name: 'send' }),
        completion(-2000000, 'failed', { target_handler_name: 'refund' }),
      ],
      end,
    );
    expect(
      groups.map((g) => [
        g.service,
        g.handler,
        g.previous.length,
        g.latest.length,
      ]),
    ).toEqual([
      ['Orders', 'charge', 0, 1],
      ['Payments', 'charge', 0, 3],
      ['Payments', 'send', 0, 1],
      ['Payments', 'refund', 1, 0],
    ]);
    const results = groups.flatMap((g) => g.latest);
    expect(count(results, 'failed')).toBe(1);
    expect(count(results, 'succeeded')).toBe(2);
    expect(count(results, 'cancelled')).toBe(1);
    expect(count(results, 'killed')).toBe(1);
  });
});
