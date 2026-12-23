import { describe, expect, it } from 'vitest';
import {
  toCompletedInvocationsBucketHref,
  toDeploymentInvocationsHref,
  toServiceAndHandlerStatusInvocationsHref,
} from './invocation-links.js';

function filters(href: string) {
  const params = new URL(href, 'http://localhost').searchParams;
  return Object.fromEntries(
    [...params].map(([key, value]) => [key, JSON.parse(value)]),
  );
}

describe('toCompletedInvocationsBucketHref', () => {
  const window = {
    start: '2026-01-01T00:00:00.000Z',
    end: '2026-01-01T01:00:00.000Z',
  };

  it('filters by exactly the outcomes it is given', () => {
    expect(
      filters(
        toCompletedInvocationsBucketHref('/ui', {
          ...window,
          outcomes: ['failed', 'killed'],
        }),
      ),
    ).toEqual({
      filter_status: { operation: 'IN', value: ['failed', 'killed'] },
      filter_completed_at: { operation: 'BETWEEN', value: window },
    });
  });

  it('narrows to a service', () => {
    const href = toCompletedInvocationsBucketHref('/ui', {
      ...window,
      outcome: 'failed',
      service: 'Payments',
    });

    expect(filters(href)).toEqual({
      filter_target_service_name: { operation: 'IN', value: ['Payments'] },
      filter_status: { operation: 'IN', value: ['failed'] },
      filter_completed_at: { operation: 'BETWEEN', value: window },
    });
  });

  it('narrows to a handler of the service', () => {
    const href = toCompletedInvocationsBucketHref('/ui', {
      ...window,
      outcome: 'failed',
      service: 'Notifications',
      handler: 'push',
    });

    expect(filters(href)).toEqual({
      filter_target_service_name: {
        operation: 'IN',
        value: ['Notifications'],
      },
      filter_target_handler_name: { operation: 'IN', value: ['push'] },
      filter_status: { operation: 'IN', value: ['failed'] },
      filter_completed_at: { operation: 'BETWEEN', value: window },
    });
  });

  it('expands an outcome keyword when no outcomes are given', () => {
    expect(
      filters(
        toCompletedInvocationsBucketHref('/ui', {
          ...window,
          outcome: 'completed',
          outcomes: [],
        }),
      ).filter_status,
    ).toEqual({
      operation: 'IN',
      value: ['succeeded', 'failed', 'cancelled', 'killed'],
    });
  });
});

describe('toDeploymentInvocationsHref', () => {
  it('lists the invocations of a deployment that have not completed', () => {
    expect(
      filters(
        toDeploymentInvocationsHref('/ui', 'dp_old', {
          notCompletedOnly: true,
        }),
      ),
    ).toEqual({
      filter_deployment: { operation: 'IN', value: ['dp_old'] },
      filter_status: {
        operation: 'NOT_IN',
        value: ['succeeded', 'failed', 'cancelled', 'killed'],
      },
    });
  });
});

describe('toServiceAndHandlerStatusInvocationsHref', () => {
  it('filters by every status it is given', () => {
    expect(
      filters(
        toServiceAndHandlerStatusInvocationsHref('/ui', 'Ledger', 'close', [
          'suspended',
          'paused',
          'suspended',
        ]),
      ),
    ).toEqual({
      filter_target_service_name: { operation: 'IN', value: ['Ledger'] },
      filter_target_handler_name: { operation: 'IN', value: ['close'] },
      filter_status: { operation: 'IN', value: ['suspended', 'paused'] },
    });
  });

  it('opens the list in the order it is given', () => {
    const params = new URL(
      toServiceAndHandlerStatusInvocationsHref(
        '/ui',
        'Catalog',
        'rebuild',
        'running',
        { sort: { field: 'transitioned_at', order: 'ASC' } },
      ),
      'http://localhost',
    ).searchParams;
    expect(params.get('sort_field')).toBe('transitioned_at');
    expect(params.get('sort_order')).toBe('ASC');
  });

  it('adds the filters it is given', () => {
    expect(
      filters(
        toServiceAndHandlerStatusInvocationsHref(
          '/ui',
          'Reports',
          'build',
          'running',
          {
            filters: [
              {
                type: 'NUMBER',
                field: 'num_errors',
                operation: 'GREATER_THAN',
                value: 0,
              },
            ],
          },
        ),
      ),
    ).toEqual({
      filter_target_service_name: { operation: 'IN', value: ['Reports'] },
      filter_target_handler_name: { operation: 'IN', value: ['build'] },
      filter_status: { operation: 'IN', value: ['running'] },
      filter_num_errors: { operation: 'GREATER_THAN', value: 0 },
    });
  });
});
