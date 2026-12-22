import type { Invocation } from '@restate/data-access-admin-api-spec';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { InvocationDetailsCard } from './InvocationDetailsCard';

const subscriptions = vi.hoisted(() => ({
  list: [] as { id: string; source: string }[],
}));
vi.mock('@restate/data-access-admin-api-hooks', async (importOriginal) => ({
  ...(await importOriginal<
    typeof import('@restate/data-access-admin-api-hooks')
  >()),
  useListSubscriptions: () => ({ data: { subscriptions: subscriptions.list } }),
}));

const invocation: Invocation = {
  id: 'inv-details',
  created_at: '2026-01-01T00:00:00.000Z',
  modified_at: '2026-01-01T00:00:00.000Z',
  scheduled_at: '2026-01-01T00:00:00.000Z',
  invoked_by: 'ingress',
  status: 'new',
  target: 'ExampleService/run',
  target_handler_name: 'run',
  target_service_name: 'ExampleService',
  target_service_ty: 'service',
  vqueue_id: 'vq-details',
};

describe('InvocationDetailsCard', () => {
  it('shows a semantic icon beside every detail label', () => {
    render(
      <MemoryRouter>
        <InvocationDetailsCard
          invocation={{
            ...invocation,
            scope: 'objects',
            target: 'StatefulCounter/increment',
            target_service_name: 'StatefulCounter',
            target_service_key: 'hot-account',
            target_service_ty: 'virtual_object',
            limit_key: 'batch/acme',
            idempotency_key: 'idempotency-key',
            trace_id: 'trace-id',
            created_using_restate_version: '1.7.3',
          }}
        />
      </MemoryRouter>,
    );

    for (const label of [
      'Virtual Object',
      'VQueue',
      'Limit key',
      'Idempotency key',
      'Trace ID',
      'Created by Restate',
    ]) {
      const icon = screen
        .getByText(label)
        .closest('span')
        ?.querySelector('svg');

      expect(icon).toBeTruthy();
      expect(icon?.parentElement?.className).toContain('h-6');
      expect(icon?.parentElement?.className).toContain('w-6');
    }

    expect(
      screen
        .getByText('Idempotency key')
        .closest('span')
        ?.querySelector('.lucide-rotate-ccw-key'),
    ).toBeTruthy();
    expect(
      screen
        .getByText('Trace ID')
        .closest('span')
        ?.querySelector('.lucide-binoculars'),
    ).toBeTruthy();
  });

  it('links directly to the VQueue details page', () => {
    render(
      <MemoryRouter>
        <InvocationDetailsCard invocation={invocation} />
      </MemoryRouter>,
    );

    const link = screen.getByRole('link', {
      name: 'Open VQueue vq-details',
    });

    expect(link.getAttribute('href')).toBe('/flow-control/vqueues/vq-details');
    expect(link.textContent).toContain('VQueue');
    expect(link.textContent).toContain('vq-details');
    expect(
      screen.queryByRole('button', { name: 'Open VQueue vq-details' }),
    ).toBeNull();
  });

  it('shows the workflow chips with icons and the chevron inside the key chip', () => {
    render(
      <MemoryRouter>
        <InvocationDetailsCard
          invocation={{
            ...invocation,
            scope: 'workflows',
            target: 'StatefulWorkflow/run',
            target_service_name: 'StatefulWorkflow',
            target_service_key: 'workflow-816',
            target_service_ty: 'workflow',
          }}
        />
      </MemoryRouter>,
    );

    const row = screen.getByRole('link', {
      name: 'Open workflow run StatefulWorkflow / workflow-816',
    });
    const keyChip = [...row.querySelectorAll('[data-chip]')].find((chip) =>
      chip.textContent?.includes('816'),
    );

    expect(row.querySelector('[data-chip] .lucide-box')).toBeTruthy();
    expect(keyChip?.querySelector('svg')).toBeTruthy();
    expect(row.textContent).toContain('StatefulWorkflow');
    expect(
      keyChip?.querySelector(
        '[data-service-target-end-content] .lucide-chevron-right',
      ),
    ).toBeTruthy();
    expect(row.querySelector(':scope > svg')).toBeNull();
  });

  it('links a restarted invocation to the original one', () => {
    render(
      <MemoryRouter>
        <InvocationDetailsCard
          invocation={{
            ...invocation,
            vqueue_id: undefined,
            invoked_by: 'restart_as_new',
            restarted_from: 'inv_original',
          }}
        />
      </MemoryRouter>,
    );

    expect(screen.getByText('Restarted from')).toBeTruthy();
    expect(
      screen.getByRole('link', { name: 'inv_original' }).getAttribute('href'),
    ).toMatch(/^\/invocations\/inv_original\b/);
  });

  it.each([
    [
      'the source',
      [{ id: 'sub_1', source: 'kafka://store/orders' }],
      'kafka://store/orders',
    ],
    ['the ID when the subscription is gone', [], 'sub_1'],
  ])('names the subscription by %s', (_, list, expected) => {
    subscriptions.list = list;
    render(
      <MemoryRouter>
        <InvocationDetailsCard
          invocation={{
            ...invocation,
            vqueue_id: undefined,
            invoked_by: 'subscription',
            invoked_by_subscription_id: 'sub_1',
          }}
        />
      </MemoryRouter>,
    );

    expect(screen.getByText('Subscription')).toBeTruthy();
    expect(screen.getByText(expected)).toBeTruthy();
  });
});
