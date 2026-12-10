import { describe, expect, it } from 'vitest';
import {
  describeHolders,
  getAttentionHref,
  getAttentionItems,
  getVisibleItems,
} from './needsAttention';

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

describe('needs attention', () => {
  it('ranks by severity, then by size, then by what is new, with each invocation in one row', () => {
    const items = getAttentionItems(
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
          deployments: 1,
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

    expect(
      items.map(({ kind, service, handler, count }) =>
        [kind, service, handler ?? '', count].join(' '),
      ),
    ).toEqual([
      'blocking Account hold 2518',
      'paused Imports run 1695',
      'paused DataSync run 142',
      'removed-deployment Orders  57',
      'failed Notifications push 88',
      'retrying Webhooks deliver 833',
      'waiting Payments  40',
      'running-long Search reindex 2',
    ]);
    expect(items[0]).toMatchObject({
      reason: '20 keys held by suspended invocations',
      holderStatuses: ['suspended'],
      recent: 0,
      oldestAt: '2026-11-29T12:00:00.000Z',
    });
    expect(items.find(({ kind }) => kind === 'waiting')).toMatchObject({
      reason: 'Held by concurrency rule northwind/eu/*',
      recent: 38,
    });
    expect(
      getVisibleItems(items, new Set()).map(
        ({ kind, service }) => `${kind} ${service}`,
      ),
    ).toEqual([
      'blocking Account',
      'paused Imports',
      'failed Notifications',
      'retrying Webhooks',
    ]);
    expect(
      getVisibleItems(items, new Set(['stuck'])).map(
        ({ kind, service }) => `${kind} ${service}`,
      ),
    ).toEqual([
      'blocking Account',
      'paused Imports',
      'paused DataSync',
      'removed-deployment Orders',
      'failed Notifications',
      'retrying Webhooks',
    ]);
  });

  it('leaves out locks and limits that have held invocations for less than five minutes', () => {
    const items = getAttentionItems(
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

    expect(items).toEqual([]);
  });

  it('links every status that holds the locks and never counts more new invocations than the row has', () => {
    const items = getAttentionItems(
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
              handler: 'close',
              status: 'paused',
              keys: 1,
              invocations: 3,
              oldestAcquiredAt: '2026-12-03T11:30:00.000Z',
            },
            {
              service: 'Ledger',
              handler: 'reconcile',
              status: 'suspended',
              keys: 1,
              invocations: 2,
              oldestAcquiredAt: '2026-12-03T11:40:00.000Z',
            },
          ],
        },
      ],
      asOf,
    );

    expect(items).toEqual([
      {
        kind: 'blocking',
        service: 'Ledger',
        count: 5,
        recent: 5,
        oldestAt: '2026-12-03T11:50:00.000Z',
        reason: '2 keys held by paused and suspended invocations',
        holderStatuses: ['paused', 'suspended'],
      },
    ]);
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
    const href = (item: Parameters<typeof getAttentionHref>[0]) =>
      linkTo(getAttentionHref(item, '/ui', new URLSearchParams(), asOf));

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
      href({
        kind: 'removed-deployment',
        service: 'Exports',
        count: 40,
        deployment: 'dp_old',
        deployments: 1,
      }),
    ).toEqual({
      filter_deployment: { operation: 'IN', value: ['dp_old'] },
      filter_status: {
        operation: 'NOT_IN',
        value: ['succeeded', 'failed', 'cancelled', 'killed'],
      },
    });
    expect(
      href({ kind: 'waiting', service: 'Payments', count: 40 })
        .filter_target_service_name,
    ).toEqual({ operation: 'IN', value: ['Payments'] });
  });
});
