import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { createMemoryRouter, MemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DeleteSelectedDeploymentsDialog,
  PruneDrainedDeploymentsDialog,
} from './Dialog';

const {
  invalidateQueriesMock,
  useDeleteDeploymentsMock,
  useListDeploymentsMock,
  useListDrainedDeploymentsMock,
} = vi.hoisted(() => ({
  invalidateQueriesMock: vi.fn(),
  useDeleteDeploymentsMock: vi.fn(),
  useListDeploymentsMock: vi.fn(),
  useListDrainedDeploymentsMock: vi.fn(),
}));

vi.mock('@restate/data-access-admin-api-hooks', () => ({
  useListDeployments: useListDeploymentsMock,
  useListDrainedDeployments: useListDrainedDeploymentsMock,
}));

vi.mock('@restate/features-deployment', () => ({
  useDeploymentAffinityWarning: () => null,
  getDeploymentLifecycle: (role: { status: string }) => role,
  DeploymentStatusBadge: ({ lifecycle }: { lifecycle: { status: string } }) =>
    lifecycle.status,
  Deployment: ({ deploymentId }: { deploymentId: string }) => (
    <div>{deploymentId}</div>
  ),
}));

vi.mock('@tanstack/react-query', () => ({
  useIsMutating: () => 0,
  useQueryClient: () => ({ invalidateQueries: invalidateQueriesMock }),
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

  it('warns only about the selected deployments in use and lists them first', () => {
    useListDrainedDeploymentsMock.mockReturnValue({
      data: new Set(['dp_drained']),
      idleDeploymentIds: new Set(['dp_drained', 'dp_staged_idle']),
      isPending: false,
      error: null,
      queryKey: ['drained-deployments'],
    });
    useListDeploymentsMock.mockReturnValue({
      data: {
        deployments: new Map(),
        roles: new Map([
          ['dp_active', { status: 'Active' }],
          ['dp_staged_idle', { status: 'Staged' }],
          ['dp_drained', { status: 'Drained' }],
        ]),
      },
      isPending: false,
      error: null,
      queryKey: ['deployments'],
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
      screen.getAllByText(/^dp_/).map((row) => row.parentElement?.textContent),
    ).toEqual(['dp_activeActive', 'dp_staged_idleStaged', 'dp_drainedDrained']);
  });
});
