import { describe, expect, it } from 'vitest';
import {
  describeHolders,
  getFailureRateProblem,
  getProblemHref,
  getProblems,
  getResumeFilters,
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

function summary(problems: Problem[]) {
  return problems.map(({ kind, service, handler, count }) =>
    [kind, service, handler ?? '', count].join(' '),
  );
}

describe('problems', () => {
  it('lists new problems first, then the rest, each by kind and then by size', () => {
    const problems = getProblems(
      [
        {
          kind: 'retrying',
          service: 'Webhooks',
          handler: 'deliver',
          count: 833,
          recent: 0,
        },
        {
          kind: 'paused',
          service: 'Imports',
          handler: 'run',
          count: 1695,
          recent: 0,
        },
        {
          kind: 'paused',
          service: 'DataSync',
          handler: 'run',
          count: 142,
          recent: 55,
        },
        {
          kind: 'failed',
          service: 'Notifications',
          handler: 'push',
          count: 88,
          failureRate: 0.09,
          usualFailureRate: 0.004,
        },
        {
          kind: 'running-long',
          service: 'Search',
          handler: 'reindex',
          count: 2,
          recent: 1,
        },
        {
          kind: 'removed-deployment',
          service: 'Orders',
          count: 57,
          deployment: 'dp_old',
        },
      ],
      [
        {
          service: 'Account',
          due: 2518,
          recentlyDue: 0,
          oldestDueAt: '2026-11-29T12:00:00.000Z',
          blocked: [{ blockedOn: 'lock', queues: 20, invocations: 2518 }],
          holders: [
            {
              service: 'Account',
              handler: 'hold',
              status: 'suspended',
              keys: 20,
              invocations: 2518,
              oldestAcquiredAt: '2026-11-29T12:00:00.000Z',
            },
          ],
        },
        {
          service: 'Payments',
          due: 40,
          recentlyDue: 38,
          oldestDueAt: '2026-12-03T11:50:00.000Z',
          blocked: [
            {
              blockedOn: 'limit-key-concurrency',
              queues: 1,
              invocations: 40,
              example: {
                resource: 'limit-key-concurrency',
                blockedRule: 'northwind/eu/*',
              },
            },
          ],
        },
        {
          service: 'Webhooks',
          due: 104,
          recentlyDue: 0,
          oldestDueAt: '2026-12-01T12:00:00.000Z',
          blocked: [],
        },
      ],
      asOf,
    );

    expect(summary(problems)).toEqual([
      'paused DataSync run 142',
      'failed Notifications push 88',
      'blocking Account hold 2518',
      'paused Imports run 1695',
      'removed-deployment Orders  57',
      'retrying Webhooks deliver 833',
      'waiting Payments  40',
      'running-long Search reindex 2',
    ]);
    expect(problems[1]).toMatchObject({ recent: 88 });
    expect(problems[2]).toMatchObject({
      reason: '20 keys held by suspended invocations',
      holderStatuses: ['suspended'],
      recent: 0,
      oldestAt: '2026-11-29T12:00:00.000Z',
    });
    expect(problems.find(({ kind }) => kind === 'waiting')).toMatchObject({
      reason: 'Held by concurrency rule northwind/eu/*',
      recent: 38,
    });
  });

  it('merges the handlers of one service that share an error, and links to exactly those', () => {
    const refused = { message: 'Connection refused', invocationId: 'inv_1' };
    const problems = getProblems(
      [
        {
          kind: 'paused',
          service: 'Billing',
          handler: 'charge',
          count: 3000,
          recent: 1000,
          oldestAt: '2026-12-03T11:05:00.000Z',
          error: refused,
        },
        {
          kind: 'paused',
          service: 'Billing',
          handler: 'refund',
          count: 2000,
          recent: 240,
          oldestAt: '2026-12-03T10:05:00.000Z',
          error: { ...refused, invocationId: 'inv_2' },
        },
        {
          kind: 'paused',
          service: 'Billing',
          handler: 'void',
          count: 620,
          recent: 0,
        },
        {
          kind: 'paused',
          service: 'Ledger',
          handler: 'post',
          count: 10,
          recent: 2,
          error: { ...refused, invocationId: 'inv_3' },
        },
      ],
      [],
      asOf,
    );

    expect(summary(problems)).toEqual([
      'paused Billing charge 5000',
      'paused Ledger post 10',
      'paused Billing void 620',
    ]);
    expect(problems[0]).toMatchObject({
      handlers: ['charge', 'refund'],
      recent: 1240,
      oldestAt: '2026-12-03T10:05:00.000Z',
      error: refused,
    });
    expect(href(problems[0]!)).toEqual({
      filter_target_service_name: { operation: 'IN', value: ['Billing'] },
      filter_target_handler_name: {
        operation: 'IN',
        value: ['charge', 'refund'],
      },
      filter_status: { operation: 'IN', value: ['paused'] },
    });
    expect(getResumeFilters(problems[0]!)).toEqual([
      {
        type: 'STRING_LIST',
        field: 'status',
        operation: 'IN',
        value: ['paused'],
      },
      {
        type: 'STRING_LIST',
        field: 'target_service_name',
        operation: 'IN',
        value: ['Billing'],
      },
      {
        type: 'STRING_LIST',
        field: 'target_handler_name',
        operation: 'IN',
        value: ['charge', 'refund'],
      },
    ]);
  });

  it('gives each deleted deployment one row and leaves its invocations out of the other rows', () => {
    const problems = getProblems(
      [
        {
          kind: 'removed-deployment',
          service: 'Ledger',
          count: 330,
          deployment: 'dp_1',
        },
        {
          kind: 'removed-deployment',
          service: 'Payments',
          count: 600,
          deployment: 'dp_1',
        },
        {
          kind: 'paused',
          service: 'Payments',
          handler: 'charge',
          count: 12,
          recent: 0,
        },
        {
          kind: 'retrying-running',
          service: 'Payments',
          handler: 'charge',
          count: 4,
          recent: 0,
        },
      ],
      [],
      asOf,
    );

    expect(summary(problems)).toEqual([
      'removed-deployment Payments  930',
      'paused Payments charge 12',
      'retrying-running Payments charge 4',
    ]);
    expect(problems[0]).toMatchObject({
      services: ['Payments', 'Ledger'],
      deployment: 'dp_1',
    });
    expect(href(problems[0]!)).toEqual({
      filter_deployment: { operation: 'IN', value: ['dp_1'] },
      filter_status: {
        operation: 'NOT_IN',
        value: ['succeeded', 'failed', 'cancelled', 'killed'],
      },
    });
    expect(getResumeFilters(problems[0]!)).toEqual([
      {
        type: 'STRING_LIST',
        field: 'status',
        operation: 'IN',
        value: ['paused'],
      },
      {
        type: 'STRING_LIST',
        field: 'deployment',
        operation: 'IN',
        value: ['dp_1'],
      },
    ]);
    expect(href(problems[1]!).filter_deployment).toEqual({
      operation: 'NOT_IN',
      value: ['dp_1'],
    });
    expect(href(problems[2]!).filter_deployment).toBeUndefined();
    expect(getResumeFilters(problems[2]!)).toBeUndefined();
  });

  it('shows the all-services failure rate only while no handler fails more than usual', () => {
    const failureRate = getFailureRateProblem(
      new Map([
        ['succeeded', 150],
        ['failed', 40],
        ['killed', 10],
        ['running', 300],
      ]),
    );

    expect(failureRate).toMatchObject({
      kind: 'failure-rate',
      count: 50,
      completed: 200,
      failureRate: 0.25,
      reason: 'Failure rate above 10% of completed invocations',
    });
    expect(
      getFailureRateProblem(
        new Map([
          ['succeeded', 950],
          ['failed', 50],
        ]),
      ),
    ).toBeUndefined();
    expect(summary(getProblems([], [], asOf, failureRate))).toEqual([
      'failure-rate   50',
    ]);
    expect(
      summary(
        getProblems(
          [{ kind: 'failed', service: 'Emails', handler: 'send', count: 40 }],
          [],
          asOf,
          failureRate,
        ),
      ),
    ).toEqual(['failed Emails send 40']);
    expect(href(failureRate!)).toEqual({
      filter_status: {
        operation: 'IN',
        value: ['failed', 'cancelled', 'killed'],
      },
    });
  });

  it('shows 8 rows when there are more than 10', () => {
    const problems = Array.from({ length: 11 }, (_, index): Problem => ({
      kind: 'paused',
      service: `Service${index}`,
      count: 100 - index,
    }));

    expect(getVisibleProblems(problems.slice(0, 10), false)).toHaveLength(10);
    expect(getVisibleProblems(problems, false)).toHaveLength(8);
    expect(getVisibleProblems(problems, true)).toHaveLength(11);
  });

  it('leaves out locks and limits that have held invocations for less than five minutes', () => {
    const problems = getProblems(
      [],
      [
        {
          service: 'Ledger',
          due: 3,
          oldestDueAt: '2026-12-03T11:58:00.000Z',
          blocked: [
            { blockedOn: 'lock', queues: 1, invocations: 3 },
            { blockedOn: 'invoker-concurrency', queues: 1, invocations: 1 },
          ],
          holders: [
            {
              service: 'Ledger',
              handler: 'reconcile',
              status: 'suspended',
              keys: 1,
              invocations: 3,
              oldestAcquiredAt: '2026-12-03T11:57:00.000Z',
            },
          ],
        },
      ],
      asOf,
    );

    expect(problems).toEqual([]);
  });

  it('links every status and handler that holds the locks and never counts more new invocations than the row has', () => {
    const problems = getProblems(
      [],
      [
        {
          service: 'Ledger',
          due: 305,
          recentlyDue: 300,
          oldestDueAt: '2026-12-03T11:50:00.000Z',
          blocked: [{ blockedOn: 'lock', queues: 2, invocations: 5 }],
          holders: [
            {
              service: 'Ledger',
              handler: 'reconcile',
              status: 'suspended',
              keys: 1,
              invocations: 2,
              oldestAcquiredAt: '2026-12-03T11:40:00.000Z',
            },
            {
              service: 'Ledger',
              handler: 'close',
              status: 'paused',
              keys: 1,
              invocations: 3,
              oldestAcquiredAt: '2026-12-03T11:30:00.000Z',
            },
          ],
        },
      ],
      asOf,
    );

    expect(problems).toEqual([
      {
        kind: 'blocking',
        service: 'Ledger',
        handler: 'close',
        handlers: ['close', 'reconcile'],
        count: 5,
        recent: 5,
        oldestAt: '2026-12-03T11:50:00.000Z',
        reason: '2 keys held by suspended and paused invocations',
        holderStatuses: ['suspended', 'paused'],
      },
    ]);
    expect(href(problems[0]!)).toEqual({
      filter_target_service_name: { operation: 'IN', value: ['Ledger'] },
      filter_target_handler_name: {
        operation: 'IN',
        value: ['close', 'reconcile'],
      },
      filter_status: { operation: 'IN', value: ['suspended', 'paused'] },
    });
  });

  it('names the holders of the locks in one sentence', () => {
    const holder = (status: string, keys: number) => ({
      service: 'Ledger',
      handler: 'reconcile',
      status,
      keys,
      invocations: keys,
    });

    expect(describeHolders([holder('running', 1)])).toBe(
      '1 key held by a running invocation',
    );
    expect(describeHolders([holder('paused', 3)])).toBe(
      '3 keys held by paused invocations',
    );
    expect(
      describeHolders([
        holder('suspended', 2),
        holder('paused', 3),
        holder('running', 1),
      ]),
    ).toBe('6 keys held by paused, suspended and running invocations');
    expect(describeHolders([holder('unknown', 2)])).toBe(
      '2 keys held by other invocations',
    );
  });

  it('opens the invocations each row counts', () => {
    expect(
      href({
        kind: 'blocking',
        service: 'Ledger',
        handler: 'close',
        count: 5,
        holderStatuses: ['paused', 'suspended', 'unknown'],
      }),
    ).toEqual({
      filter_target_service_name: { operation: 'IN', value: ['Ledger'] },
      filter_target_handler_name: { operation: 'IN', value: ['close'] },
      filter_status: { operation: 'IN', value: ['paused', 'suspended'] },
    });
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
