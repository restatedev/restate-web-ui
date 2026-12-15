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
  restateContext,
  useDeleteDeploymentsMock,
  useListDeploymentsMock,
  useListDrainedDeploymentsMock,
} = vi.hoisted(() => ({
  invalidateQueriesMock: vi.fn(),
  restateContext: { supportsSafeDeploymentDelete: false },
  useDeleteDeploymentsMock: vi.fn(),
  useListDeploymentsMock: vi.fn(),
  useListDrainedDeploymentsMock: vi.fn(),
}));

vi.mock('@restate/features-restate-context', () => ({
  useRestateContext: () => restateContext,
}));

vi.mock('@restate/data-access-admin-api-hooks', () => ({
  useListDeployments: useListDeploymentsMock,
  useListDrainedDeployments: useListDrainedDeploymentsMock,
}));

vi.mock('@restate/features-deployment', () => ({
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

function renderInRouter(element: ReactNode, url: string) {
  render(
    <RouterProvider
      router={createMemoryRouter([{ path: '/', element }], {
        initialEntries: [url],
      })}
    />,
  );
}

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

  it('warns when selected deployments include an active deployment', () => {
    useListDrainedDeploymentsMock.mockReturnValue({
      data: new Set(['dp_drained']),
      isPending: false,
      error: null,
      queryKey: ['drained-deployments'],
    });
    useListDeploymentsMock.mockReturnValue({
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
              deploymentIds={['dp_active', 'dp_drained']}
              onDeleted={vi.fn()}
            />
          ),
        },
      ],
      { initialEntries: ['/?deleteSelectedDeployments=true'] },
    );

    render(<RouterProvider router={router} />);

    expect(
      screen.getByText(/1 selected deployment is active/).textContent,
    ).toContain('Active deployments selected: 1 selected deployment is active');
  });

  it.each([
    { supportsSafeDeploymentDelete: true, force: false },
    { supportsSafeDeploymentDelete: false, force: true },
  ])(
    'deletes drained deployments with force $force when safe deletion is $supportsSafeDeploymentDelete',
    ({ supportsSafeDeploymentDelete, force }) => {
      restateContext.supportsSafeDeploymentDelete =
        supportsSafeDeploymentDelete;
      useListDrainedDeploymentsMock.mockReturnValue({
        data: new Set(['dp_drained']),
        isPending: false,
        error: null,
        queryKey: ['drained-deployments'],
      });
      useListDeploymentsMock.mockReturnValue({
        isPending: false,
        error: null,
        queryKey: ['deployments'],
      });

      renderInRouter(
        <PruneDrainedDeploymentsDialog />,
        '/?pruneDrainedDeployments=true',
      );

      expect(useDeleteDeploymentsMock).toHaveBeenLastCalledWith({ force });
    },
  );

  it('always forces the deletion of selected deployments', () => {
    restateContext.supportsSafeDeploymentDelete = true;
    useListDrainedDeploymentsMock.mockReturnValue({
      data: new Set(),
      isPending: false,
      error: null,
      queryKey: ['drained-deployments'],
    });
    useListDeploymentsMock.mockReturnValue({
      isPending: false,
      error: null,
      queryKey: ['deployments'],
    });

    renderInRouter(
      <DeleteSelectedDeploymentsDialog
        deploymentIds={['dp_active']}
        onDeleted={vi.fn()}
      />,
      '/?deleteSelectedDeployments=true',
    );

    expect(useDeleteDeploymentsMock).toHaveBeenLastCalledWith({ force: true });
  });
});
