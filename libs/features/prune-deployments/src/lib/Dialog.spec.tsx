import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { createMemoryRouter, MemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DeleteSelectedDeploymentsDialog,
  PruneDrainedDeploymentsDialog,
} from './Dialog';

const {
  useDeleteDeploymentsMock,
  useListDeploymentsMock,
  useListDrainedDeploymentsMock,
  features,
} = vi.hoisted(() => ({
  features: new Set<string>(),
  useDeleteDeploymentsMock: vi.fn(),
  useListDeploymentsMock: vi.fn(),
  useListDrainedDeploymentsMock: vi.fn(),
}));

vi.mock('@restate/data-access-admin-api-hooks', () => ({
  useListDeployments: useListDeploymentsMock,
  useListDrainedDeployments: useListDrainedDeploymentsMock,
}));

vi.mock('@restate/data-access-admin-api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@restate/data-access-admin-api')>()),
  useFeatures: () => features,
}));

vi.mock('@restate/features-restate-context', () => ({
  useRestateContext: () => ({}),
}));

vi.mock('@restate/features-deployment', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@restate/features-deployment')>()),
  useDeploymentAffinityWarning: () => 'Affinity warning',
  getDeploymentLifecycle: (role: { status: string }) => role,
  DeploymentStatusBadge: ({ lifecycle }: { lifecycle?: { status: string } }) =>
    lifecycle?.status,
  Deployment: ({ deploymentId }: { deploymentId: string }) => (
    <div>{deploymentId}</div>
  ),
}));

vi.mock('@tanstack/react-query', () => ({
  useIsMutating: () => 0,
}));

vi.mock('./useDeleteDeployments', () => ({
  useDeleteDeployments: useDeleteDeploymentsMock,
}));

vi.mock('@restate/ui-dialog', () => ({
  DialogClose: ({ children }: { children: ReactNode }) => children,
  DialogContent: ({ children }: { children: ReactNode }) => children,
  DialogFooter: ({ children }: { children: ReactNode }) => children,
  DialogTitle: ({ children }: { children: ReactNode }) => <h3>{children}</h3>,
  QueryDialog: ({ children }: { children: ReactNode }) => children,
}));

describe('PruneDrainedDeploymentsDialog', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    features.clear();
    useDeleteDeploymentsMock.mockReturnValue({
      progress: null,
      isPending: false,
      mutateAsync: vi.fn(),
    });
  });

  it('does not load deployments while closed', () => {
    render(
      <MemoryRouter initialEntries={['/?view=deployments']}>
        <PruneDrainedDeploymentsDialog />
      </MemoryRouter>,
    );

    expect(useListDrainedDeploymentsMock).not.toHaveBeenCalled();
    expect(useListDeploymentsMock).not.toHaveBeenCalled();
  });

  it.each([true, false])(
    'warns about waiting invocations only when it cannot check them: checks %s',
    (checksAffinity) => {
      if (checksAffinity) {
        features.add('sys_invocation.affinity_columns');
      }
      useListDrainedDeploymentsMock.mockReturnValue({
        data: new Set(['dp_drained']),
        idleDeploymentIds: new Set(['dp_drained']),
        isPending: false,
        error: null,
      });
      useListDeploymentsMock.mockReturnValue({
        data: { deployments: new Map(), services: new Map() },
        isPending: false,
        error: null,
      });

      const router = createMemoryRouter(
        [{ path: '/', element: <PruneDrainedDeploymentsDialog /> }],
        { initialEntries: ['/?pruneDrainedDeployments=true'] },
      );
      render(<RouterProvider router={router} />);

      expect(screen.getByText('dp_drained')).toBeTruthy();
      expect(Boolean(screen.queryByText('Affinity warning'))).toBe(
        !checksAffinity,
      );
      expect(Boolean(screen.queryByText(/no unfinished invocations/))).toBe(
        checksAffinity,
      );
    },
  );

  it('warns only about the selected deployments in use and lists them first', () => {
    useListDrainedDeploymentsMock.mockReturnValue({
      data: new Set(['dp_drained']),
      idleDeploymentIds: new Set(['dp_drained', 'dp_staged_idle']),
      isPending: false,
      error: null,
    });
    useListDeploymentsMock.mockReturnValue({
      data: {
        deployments: new Map(),
        services: new Map([
          [
            'acme.Cart',
            {
              latestDeploymentId: 'dp_active',
              sortedRevisions: [3, 2, 1],
              deployments: {
                3: ['dp_staged_idle'],
                2: ['dp_active'],
                1: ['dp_kept'],
              },
            },
          ],
        ]),
        roles: new Map([
          ['dp_active', { status: 'Active' }],
          ['dp_staged_idle', { status: 'Staged' }],
          ['dp_drained', { status: 'Drained' }],
        ]),
      },
      isPending: false,
      error: null,
    });

    const router = createMemoryRouter(
      [
        {
          path: '/',
          element: (
            <DeleteSelectedDeploymentsDialog
              deploymentIds={['dp_staged_idle', 'dp_drained', 'dp_active']}
              onDeleted={vi.fn()}
            />
          ),
        },
      ],
      { initialEntries: ['/?deleteSelectedDeployments=true'] },
    );

    render(<RouterProvider router={router} />);

    expect(
      screen.getByText(/1 selected deployment, listed first/).textContent,
    ).toContain(
      'Deployments in use: 1 selected deployment, listed first, is the latest for a service',
    );
    expect(
      screen.getByText(/becomes the latest for acme.Cart/).textContent,
    ).toBe(
      'dp_kept becomes the latest for acme.Cart, because it has the highest revision',
    );
    expect(
      screen
        .getAllByText(/^dp_/, { selector: 'div' })
        .map((row) => row.parentElement?.textContent),
    ).toEqual(['dp_activeActive', 'dp_staged_idleStaged', 'dp_drainedDrained']);
  });

  describe.each(['drained', 'selected'])('%s: checks again', (mode) => {
    const ids = ['dp_1', 'dp_2'];
    const everything = new Set(ids);

    it.each([
      {
        name: 'deletes when nothing changed',
        current: { idleIds: everything, drainedIds: everything },
        deleted: [ids],
        saysChanged: false,
      },
      {
        name: 'asks to confirm again when a deployment came into use',
        current: { idleIds: new Set(['dp_1']), drainedIds: new Set(['dp_1']) },
        deleted: [],
        saysChanged: true,
      },
      {
        name: 'deletes nothing when the check fails or is cancelled',
        current: undefined,
        deleted: [],
        saysChanged: false,
      },
    ])('$name', async ({ current, deleted, saysChanged }) => {
      const mutateAsync = vi.fn().mockResolvedValue({ failedCount: 1 });
      useDeleteDeploymentsMock.mockReturnValue({
        progress: null,
        isPending: false,
        mutateAsync,
      });
      const recheck = vi.fn().mockResolvedValue(current);
      useListDrainedDeploymentsMock.mockReturnValue({
        data: everything,
        idleDeploymentIds: everything,
        isPending: false,
        error: null,
        recheck,
      });
      useListDeploymentsMock.mockReturnValue({
        data: { deployments: new Map(), services: new Map() },
        isPending: false,
        error: null,
      });
      const element =
        mode === 'drained' ? (
          <PruneDrainedDeploymentsDialog />
        ) : (
          <DeleteSelectedDeploymentsDialog
            deploymentIds={ids}
            onDeleted={vi.fn()}
          />
        );
      const router = createMemoryRouter([{ path: '/', element }], {
        initialEntries: [
          '/?pruneDrainedDeployments=true&deleteSelectedDeployments=true',
        ],
      });
      render(<RouterProvider router={router} />);
      const submit = screen.getByRole('button', { name: 'Delete deployments' });

      fireEvent.click(submit);

      await waitFor(() => expect(recheck).toHaveBeenCalledTimes(1));
      await waitFor(() => expect(submit.hasAttribute('disabled')).toBe(false));
      expect(mutateAsync.mock.calls.map(([deletedIds]) => deletedIds)).toEqual(
        deleted,
      );
      expect(Boolean(screen.queryByText(/Nothing was deleted/))).toBe(
        saysChanged,
      );
      expect(useListDrainedDeploymentsMock).toHaveBeenCalledWith(
        { refetchOnMount: 'always' },
        true,
      );
    });
  });

  it('asks to confirm again when a rollback made a drained deployment staged', async () => {
    const mutateAsync = vi.fn();
    useDeleteDeploymentsMock.mockReturnValue({
      progress: null,
      isPending: false,
      mutateAsync,
    });
    useListDrainedDeploymentsMock.mockReturnValue({
      data: new Set(['dp_1', 'dp_2']),
      idleDeploymentIds: new Set(['dp_1', 'dp_2']),
      isPending: false,
      error: null,
      recheck: async () => ({
        idleIds: new Set(['dp_1', 'dp_2']),
        drainedIds: new Set(['dp_1']),
      }),
    });
    useListDeploymentsMock.mockReturnValue({
      data: { deployments: new Map(), services: new Map() },
      isPending: false,
      error: null,
    });
    const router = createMemoryRouter(
      [{ path: '/', element: <PruneDrainedDeploymentsDialog /> }],
      { initialEntries: ['/?pruneDrainedDeployments=true'] },
    );
    render(<RouterProvider router={router} />);

    fireEvent.click(screen.getByRole('button', { name: 'Delete deployments' }));

    expect(await screen.findByText(/Nothing was deleted/)).toBeTruthy();
    expect(mutateAsync).not.toHaveBeenCalled();
  });

  it('deletes the latest last when the selection needs several requests', async () => {
    const mutateAsync = vi.fn().mockResolvedValue({ failedCount: 1 });
    useDeleteDeploymentsMock.mockReturnValue({
      progress: null,
      isPending: false,
      mutateAsync,
    });
    const stagedIds = Array.from({ length: 1000 }, (_, i) => `dp_staged_${i}`);
    useListDrainedDeploymentsMock.mockReturnValue({
      data: new Set(),
      idleDeploymentIds: new Set(stagedIds.slice(1)),
      isPending: false,
      error: null,
      recheck: async () => ({
        idleIds: new Set(stagedIds.slice(1)),
        drainedIds: new Set(),
      }),
    });
    useListDeploymentsMock.mockReturnValue({
      data: {
        deployments: new Map(),
        roles: new Map(
          ['dp_latest', ...stagedIds].map((id) => [
            id,
            { latestFor: id === 'dp_latest' ? ['Greeter'] : [] },
          ]),
        ),
      },
      isPending: false,
      error: null,
    });
    const router = createMemoryRouter(
      [
        {
          path: '/',
          element: (
            <DeleteSelectedDeploymentsDialog
              deploymentIds={['dp_latest', ...stagedIds]}
              onDeleted={vi.fn()}
            />
          ),
        },
      ],
      { initialEntries: ['/?deleteSelectedDeployments=true'] },
    );
    render(<RouterProvider router={router} />);

    fireEvent.click(screen.getByRole('button', { name: 'Delete deployments' }));

    await waitFor(() => expect(mutateAsync).toHaveBeenCalledTimes(1));
    const deletedIds: string[] = mutateAsync.mock.calls[0]?.[0];
    expect(deletedIds).toHaveLength(1001);
    expect(deletedIds.at(-1)).toBe('dp_latest');
  });
});
