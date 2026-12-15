import { describe, expect, it } from 'vitest';
import {
  shouldLoadOverviewDetails,
  getProblemHref,
  getLiveProblemCounts,
  getProblems,
  getVisibleProblems,
  type Problem,
} from './problems';

const asOf = '2026-12-03T12:00:00.000Z';

function linkTo(href: string) {
  const params = new URL(href, 'http://localhost').searchParams;
  return Object.fromEntries(
    [...params].map(([key, value]) => [
      key,
      key.startsWith('filter_') ? JSON.parse(value) : value,
    ]),
  );
}

const href = (problem: Problem) =>
  linkTo(getProblemHref(problem, '/ui', new URLSearchParams(), asOf));

describe('problems', () => {
  it('compares overlapping live counts separately and never treats an unavailable check as zero', () => {
    const groups = [
      { service: 'Ledger', kind: 'paused' as const, count: 3 },
      { service: 'Ledger', kind: 'removed-deployment' as const, count: 3 },
      { service: 'Payments', kind: 'paused' as const, count: 4 },
      { service: 'Payments', kind: 'failed' as const, count: 15 },
    ];
    expect(getLiveProblemCounts(groups, ['examples'])).toEqual({
      paused: 7,
      backingOff: 0,
      missingDeployment: 3,
    });
    expect(getLiveProblemCounts([], [])).toEqual({
      paused: 0,
      backingOff: 0,
      missingDeployment: 0,
    });
    expect(getLiveProblemCounts(groups, ['problems'])).toBeUndefined();
    expect(getLiveProblemCounts(groups, ['deployments'])).toBeUndefined();
    expect(getLiveProblemCounts(undefined, [])).toBeUndefined();
  });

  it('only auto-loads details after a complete, small, nonempty gauge count', () => {
    expect(shouldLoadOverviewDetails(true, 1, false)).toBe(true);
    expect(shouldLoadOverviewDetails(true, 50_000, false)).toBe(true);
    for (const count of [undefined, 0, 50_001, 1_000_000])
      expect(shouldLoadOverviewDetails(true, count, false)).toBe(false);
    expect(shouldLoadOverviewDetails(false, 1, false)).toBe(false);
    expect(shouldLoadOverviewDetails(true, 1, true)).toBe(false);
  });

  it('keeps handlers with matching example text independent and links to the whole selected group', () => {
    const message = 'gateway timeout';
    const problems = getProblems(
      [
        {
          kind: 'paused',
          service: 'Billing',
          handler: 'charge',
          count: 12,
          recent: 0,
          error: { message, invocationId: 'inv_charge' },
        },
        {
          kind: 'paused',
          service: 'Billing',
          handler: 'refund',
          count: 1,
          recent: 1,
          error: { message, invocationId: 'inv_refund' },
        },
      ],
      [],
    );
    expect(problems).toHaveLength(2);
    expect(problems[0]).toMatchObject({
      handler: 'refund',
      count: 1,
      error: { invocationId: 'inv_refund' },
    });
    expect(href(problems[1]!)).toEqual({
      filter_target_service_name: { operation: 'IN', value: ['Billing'] },
      filter_target_handler_name: { operation: 'IN', value: ['charge'] },
      filter_status: { operation: 'IN', value: ['paused'] },
    });
  });

  it('keeps a removed deployment across all live statuses, without subtracting from overlapping groups', () => {
    const [pinned, paused] = getProblems(
      [
        { kind: 'paused', service: 'Ledger', count: 4 },
        {
          kind: 'removed-deployment',
          service: 'Payments',
          deployment: 'dp_old',
          count: 3,
          byStatus: { suspended: 3 },
        },
        {
          kind: 'removed-deployment',
          service: 'Ledger',
          deployment: 'dp_old',
          count: 4,
          byStatus: { paused: 3, suspended: 1 },
        },
      ],
      [],
    );
    expect(pinned).toMatchObject({
      count: 7,
      services: ['Ledger', 'Payments'],
      byStatus: { paused: 3, suspended: 4 },
    });
    expect(href(pinned!)).toEqual({
      filter_deployment: { operation: 'IN', value: ['dp_old'] },
      filter_status: {
        operation: 'NOT_IN',
        value: ['succeeded', 'failed', 'cancelled', 'killed'],
      },
    });
    expect(paused?.count).toBe(4);
    expect(href(paused!).filter_deployment).toBeUndefined();
  });

  it('uses each queue’s age, raises paused holders immediately and preserves the exact holder and queue links', () => {
    const holder = {
      service: 'Ledger',
      handler: 'settle',
      status: 'paused',
      id: 'inv_42',
    };
    const recent = { invocations: 3, recentlyDue: 3, oldestDueAt: asOf };
    const old = {
      invocations: 6,
      recentlyDue: 2,
      oldestDueAt: '2026-12-03T11:55:00.000Z',
    };
    const problems = getProblems(
      [],
      [
        {
          service: 'Ledger',
          due: 18,
          oldestDueAt: old.oldestDueAt,
          blocked: [
            { ...recent, blockedOn: 'lock', holder, queueId: 'vq_one' },
            {
              ...recent,
              blockedOn: 'lock',
              holder: { ...holder, status: 'running' },
              queueId: 'vq_two',
            },
            { ...old, blockedOn: 'invoker-concurrency', queueId: 'vq_three' },
            { ...old, blockedOn: 'unknown' },
          ],
        },
      ],
      asOf,
    );
    expect(problems).toHaveLength(3);
    const link = (problem: Problem) =>
      getProblemHref(problem, '/ui', new URLSearchParams(), asOf);
    expect(problems[0]).toMatchObject({
      kind: 'blocking',
      count: 3,
      recent: 3,
      oldestAt: asOf,
    });
    expect(link(problems[0]!)).toBe('/ui/invocations/inv_42');
    expect(link(problems.find((p) => p.wait?.queueId === 'vq_three')!)).toBe(
      '/ui/flow-control/vqueues/vq_three',
    );
    expect(problems.find((p) => p.wait?.blockedOn === 'unknown')).toMatchObject(
      { kind: 'waiting', count: 6, recent: 2 },
    );
  });

  it('caps the number of rendered rows when many queues are blocked', () => {
    const list = Array.from({ length: 500 }, (): Problem => ({
      kind: 'waiting',
      service: 'Ledger',
      count: 1,
    }));
    expect(getVisibleProblems(list.slice(0, 10), 8)).toHaveLength(10);
    expect(getVisibleProblems(list, 8)).toHaveLength(8);
    expect(getVisibleProblems(list, 108)).toHaveLength(108);
  });

  it('matches status, handler and completion-time filters', () => {
    expect(
      href({
        kind: 'running-long',
        service: 'Catalog',
        handler: 'rebuild',
        count: 2,
      }),
    ).toEqual({
      filter_target_service_name: { operation: 'IN', value: ['Catalog'] },
      filter_target_handler_name: { operation: 'IN', value: ['rebuild'] },
      filter_status: { operation: 'IN', value: ['running'] },
      sort_field: 'transitioned_at',
      sort_order: 'ASC',
    });
    expect(
      href({
        kind: 'retrying-running',
        service: 'Reports',
        handler: 'build',
        count: 3,
      }),
    ).toEqual({
      filter_target_service_name: { operation: 'IN', value: ['Reports'] },
      filter_target_handler_name: { operation: 'IN', value: ['build'] },
      filter_status: { operation: 'IN', value: ['running'] },
      filter_num_errors: { operation: 'GREATER_THAN', value: 0 },
    });
    expect(
      href({
        kind: 'retrying',
        service: 'Webhooks',
        handler: 'deliver',
        count: 3,
      }),
    ).toEqual({
      filter_target_service_name: { operation: 'IN', value: ['Webhooks'] },
      filter_target_handler_name: { operation: 'IN', value: ['deliver'] },
      filter_status: { operation: 'IN', value: ['backing-off'] },
    });
    expect(
      href({
        kind: 'failed',
        service: 'Emails',
        handler: 'send',
        count: 88,
      }),
    ).toEqual({
      filter_target_service_name: { operation: 'IN', value: ['Emails'] },
      filter_target_handler_name: { operation: 'IN', value: ['send'] },
      filter_status: { operation: 'IN', value: ['failed'] },
      filter_completed_at: {
        operation: 'BETWEEN',
        value: { start: '2026-12-03T11:00:00.000Z', end: asOf },
      },
    });
    expect(
      href({ kind: 'waiting', service: 'Payments', count: 40 })
        .filter_target_service_name,
    ).toEqual({ operation: 'IN', value: ['Payments'] });
  });
});
