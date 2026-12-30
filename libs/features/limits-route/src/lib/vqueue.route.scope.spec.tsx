import type { VqueueSnapshot } from '@restate/data-access-admin-api-spec';
import { render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { vqueue } from './vqueue.route';

const queue = vi.hoisted(() => ({ snapshot: null as unknown }));

vi.mock('@restate/data-access-admin-api-hooks', async (importOriginal) => ({
  ...(await importOriginal<
    typeof import('@restate/data-access-admin-api-hooks')
  >()),
  useGetVqueue: () => ({ data: queue.snapshot, refetch: vi.fn() }),
  useGetVqueueEntries: () => ({ refetch: vi.fn() }),
}));
vi.mock('@restate/features-restate-context', async (importOriginal) => ({
  ...(await importOriginal<
    typeof import('@restate/features-restate-context')
  >()),
  useRestateContext: () => ({ baseUrl: '/scopes/acme.eu', scope: 'acme.eu' }),
}));
vi.mock('@restate/features-batch-operations', () => ({
  BatchActionsTrigger: () => null,
  useBatchOperations: () => ({}),
}));
vi.mock('@restate/ui-breadcrumbs', () => ({ Breadcrumbs: () => null }));
vi.mock('./VQueueCards', () => ({
  VQueueActivityCard: () => null,
  VQueueDurationsCard: () => null,
}));
vi.mock('./VQueueEntriesTable', () => ({
  hasBlockedVqueueHeadInRows: () => false,
  VQueueEntriesTable: () => null,
}));

function openQueue(snapshot: unknown) {
  queue.snapshot = snapshot;
  const router = createMemoryRouter(
    [
      {
        path: '/scopes/:scope/flow-control/vqueues/:vqueueId',
        Component: vqueue.Component,
      },
      {
        path: '/flow-control/vqueues/:vqueueId',
        element: <p>Outside the scope</p>,
      },
    ],
    {
      initialEntries: [
        '/scopes/acme.eu/flow-control/vqueues/vq_1?stage=running',
      ],
    },
  );
  render(<RouterProvider router={router} />);
  return router.state.location;
}

function snapshot(scope?: string) {
  return {
    identity: { scope },
    status: {},
    counts: {},
  } as unknown as VqueueSnapshot;
}

describe('a VQueue opened inside a scope', () => {
  it.each([undefined, 'acme.us'])(
    'leaves the scope when the queue belongs to %s',
    async (scope) => {
      openQueue(snapshot(scope));

      expect(await screen.findByText('Outside the scope')).toBeTruthy();
    },
  );

  it('stays in the scope of the queue', () => {
    expect(openQueue(snapshot('acme.eu')).pathname).toBe(
      '/scopes/acme.eu/flow-control/vqueues/vq_1',
    );
    expect(screen.queryByText('Outside the scope')).toBeNull();
  });

  it('says that a removed queue is not found', () => {
    openQueue(null);

    expect(screen.getByText('VQueue not found')).toBeTruthy();
  });
});
