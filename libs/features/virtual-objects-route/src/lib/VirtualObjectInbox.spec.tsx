import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { VirtualObjectInbox } from './VirtualObjectInbox';

const batchOperations = vi.hoisted(() => ({
  batchCancel: vi.fn(),
  batchKill: vi.fn(),
}));

vi.mock('@restate/features-batch-operations', async (importOriginal) => ({
  ...(await importOriginal<
    typeof import('@restate/features-batch-operations')
  >()),
  useBatchOperations: () => batchOperations,
}));

class ResizeObserverMock implements ResizeObserver {
  observe = vi.fn();
  unobserve = vi.fn();
  disconnect = vi.fn();
}

describe('VirtualObjectInbox', () => {
  beforeEach(() => {
    vi.stubGlobal('ResizeObserver', ResizeObserverMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each([
    [undefined, { field: 'scope', type: 'NULL', operation: 'IS' }],
    [
      'tenant.a',
      {
        field: 'scope',
        type: 'STRING',
        operation: 'EQUALS',
        value: 'tenant.a',
      },
    ],
  ])(
    'cancels only waiting invocations from the inbox VQueues with scope %s',
    async (scope, scopeFilter) => {
      const user = userEvent.setup();
      render(
        <MemoryRouter>
          <VirtualObjectInbox
            identity={{ service: 'acme.Cart', key: 'cart.1', scope }}
            data={{
              rows: [],
              vqueues: [
                { id: 'vq_team_a', limitKey: 'team-a', numInbox: 2 },
                { id: 'vq_no_limit', numInbox: 1 },
              ],
              inboxCount: 2,
              limit: 25,
              truncated: false,
            }}
            error={null}
            isPending={false}
          />
        </MemoryRouter>,
      );

      await user.click(screen.getByRole('button', { name: /actions/i }));
      await user.click(
        await screen.findByRole('menuitem', { name: 'Cancel…' }),
      );

      expect(batchOperations.batchCancel).toHaveBeenLastCalledWith({
        filters: [
          {
            field: 'target_service_ty',
            type: 'STRING',
            operation: 'EQUALS',
            value: 'virtual_object',
          },
          {
            field: 'target_service_name',
            type: 'STRING',
            operation: 'EQUALS',
            value: 'acme.Cart',
          },
          {
            field: 'target_service_key',
            type: 'STRING',
            operation: 'EQUALS',
            value: 'cart.1',
          },
          scopeFilter,
          {
            field: 'status',
            type: 'STRING_LIST',
            operation: 'IN',
            value: ['scheduled', 'new'],
          },
          {
            field: 'vqueue_id',
            type: 'STRING_LIST',
            operation: 'IN',
            value: ['vq_team_a', 'vq_no_limit'],
          },
        ],
      });
    },
  );
});
