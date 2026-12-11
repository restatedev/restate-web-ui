import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ResumeInvocation } from './ResumeInvocation';
import { RestartInvocation } from './RestartInvocation';

const { mutate, invocation } = vi.hoisted(() => ({
  mutate: vi.fn(),
  invocation: {
    id: 'inv_1',
    target_service_name: 'Greeter',
    pinned_deployment_id: 'dp_v1' as string | undefined,
    pinned_service_protocol_version: 5,
    deployment_tag: 'canary',
  },
}));

function deployment(id: string, revision: number) {
  return {
    id,
    uri: `http://${id}:9080/`,
    min_protocol_version: 5,
    max_protocol_version: 5,
    services: [{ name: 'Greeter', revision }],
  };
}

vi.mock('@restate/features-restate-context', async (importOriginal) => ({
  ...(await importOriginal<
    typeof import('@restate/features-restate-context')
  >()),
  useRestateContext: () => ({ baseUrl: '', supportsDeploymentTags: true }),
}));

vi.mock('@restate/data-access-admin-api-hooks', async (importOriginal) => {
  const deployments = new Map(
    [
      deployment('dp_v1', 1),
      deployment('dp_v2', 2),
      deployment('dp_v3', 3),
    ].map((d) => [d.id, d]),
  );
  return {
    ...(await importOriginal<
      typeof import('@restate/data-access-admin-api-hooks')
    >()),
    useGetInvocation: () => ({ data: invocation }),
    useGetCachedInvocationJournalWithInvocationV2: () => ({ data: undefined }),
    useListDeployments: () => ({
      data: {
        deployments,
        services: new Map([
          [
            'Greeter',
            {
              deployments: { 1: ['dp_v1'], 2: ['dp_v2'], 3: ['dp_v3'] },
              sortedRevisions: [3, 2, 1],
              revisionsSet: new Set([1, 2, 3]),
            },
          ],
        ]),
        sortedServiceNames: ['Greeter'],
      },
    }),
    useServiceRoutes: () => ({
      byService: new Map([
        [
          'Greeter',
          {
            name: 'Greeter',
            ty: 'Service',
            defaultRoute: { deploymentId: 'dp_v1', revision: 1, public: true },
            taggedRoutes: new Map([
              ['canary', { deploymentId: 'dp_v2', revision: 2, public: true }],
            ]),
          },
        ],
      ]),
      byDeployment: new Map([
        ['dp_v1', new Map([['Greeter', { servesDefault: true, tags: [] }]])],
        [
          'dp_v2',
          new Map([['Greeter', { servesDefault: false, tags: ['canary'] }]]),
        ],
      ]),
      allTags: ['canary'],
      isLoaded: true,
    }),
    useResumeInvocation: () => ({ mutate, reset: vi.fn() }),
    useRestartInvocationAsNew: () => ({ mutate, reset: vi.fn() }),
  };
});

afterEach(() => {
  cleanup();
  mutate.mockReset();
  invocation.pinned_deployment_id = 'dp_v1';
});

async function open(element: React.ReactNode, initialEntry: string) {
  const router = createMemoryRouter([{ path: '*', element }], {
    initialEntries: [initialEntry],
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: /Deployment$/ }));
  return user;
}

describe('ResumeInvocation', () => {
  it('labels every route and resumes on the explicit deployment that was picked', async () => {
    const user = await open(
      <ResumeInvocation.Dialog />,
      '/?resume-invocation=inv_1',
    );

    const options = screen.getAllByRole('option');
    expect(options.map((option) => option.textContent)).toEqual([
      expect.stringContaining('CurrentDefault'),
      expect.stringContaining('canary'),
      expect.not.stringMatching(/Latest|Default|canary/),
    ]);
    await user.click(within(options[1] as HTMLElement).getByText('canary'));
    await user.click(screen.getByRole('button', { name: 'Resume' }));

    expect(mutate).toHaveBeenCalledWith({
      parameters: {
        path: { invocation_id: 'inv_1' },
        query: { deployment: 'dp_v2' },
      },
    });
  });
});

describe('RestartInvocation', () => {
  it('defaults to the deployment that the invocation’s tag routes to', async () => {
    invocation.pinned_deployment_id = undefined;
    await open(<RestartInvocation.Dialog />, '/?restart-new-invocation=inv_1');

    const options = screen.getAllByRole('option');
    expect(options).toHaveLength(1);
    expect(options[0]?.textContent).toContain('dp_v2');
    expect(options[0]?.textContent).toContain('canary');
  });
});
