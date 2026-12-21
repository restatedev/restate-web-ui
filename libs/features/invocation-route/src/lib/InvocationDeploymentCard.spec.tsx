import type { Invocation } from '@restate/data-access-admin-api-spec';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { InvocationDeploymentCard } from './InvocationDeploymentCard';

const context = vi.hoisted(() => ({ tunnel: undefined as unknown }));
vi.mock('@restate/features-restate-context', async (importOriginal) => ({
  ...(await importOriginal<
    typeof import('@restate/features-restate-context')
  >()),
  useRestateContext: () => ({ baseUrl: '', tunnel: context.tunnel }),
}));

const deployments = vi.hoisted(() => ({
  uri: '',
  versionId: undefined as string | undefined,
}));
vi.mock('@restate/data-access-admin-api-hooks', async (importOriginal) => ({
  ...(await importOriginal<
    typeof import('@restate/data-access-admin-api-hooks')
  >()),
  useListDeployments: () => ({
    data: {
      deployments: new Map([
        [
          'dp_1',
          {
            id: 'dp_1',
            uri: deployments.uri,
            version_id: deployments.versionId,
            services: [{ name: 'Greeter', revision: 2 }],
          },
        ],
      ]),
    },
  }),
}));

const invocation = {
  id: 'inv_1',
  target_service_name: 'Greeter',
  last_attempt_deployment_id: 'dp_1',
  last_attempt_server: 'restate-sdk-typescript/1.18.2',
} as Invocation;

function renderCard(overrides: Partial<Invocation> = {}) {
  render(
    <MemoryRouter>
      <InvocationDeploymentCard invocation={{ ...invocation, ...overrides }} />
    </MemoryRouter>,
  );
}

describe('InvocationDeploymentCard', () => {
  it('shows the address, revision and SDK of the deployment', () => {
    context.tunnel = undefined;
    deployments.uri = 'http://localhost:9080/';
    renderCard();

    expect(
      screen.getByRole('link', {
        name: 'Open deployment http://localhost:9080/',
      }),
    ).toBeTruthy();
    expect(screen.getByText('TypeScript SDK')).toBeTruthy();
    expect(screen.getByText('1.18.2')).toBeTruthy();
    expect(screen.getByText('2')).toBeTruthy();
  });

  it('shows the version ID and the affinity set by the version header', () => {
    context.tunnel = undefined;
    deployments.uri = 'http://localhost:9080/';
    deployments.versionId = 'greeter-v2';
    renderCard({
      invoked_by: 'ingress',
      affinity_policy: 'required',
      affinity_deployment_id: 'dp_1',
    });

    expect(screen.getByText('Version ID')).toBeTruthy();
    expect(screen.getByText('greeter-v2')).toBeTruthy();
    expect(screen.getByText('Affinity')).toBeTruthy();
    expect(screen.getByText('Required')).toBeTruthy();
    deployments.versionId = undefined;
  });

  it('shows the deployment an invocation must run on before any attempt', () => {
    context.tunnel = undefined;
    deployments.uri = 'http://localhost:9080/';
    renderCard({
      last_attempt_deployment_id: undefined,
      last_attempt_server: undefined,
      invoked_by: 'service',
      affinity_policy: 'required',
      affinity_deployment_id: 'dp_1',
    });

    expect(screen.queryByText('Last attempt')).toBeNull();
    expect(screen.queryByText('Pinned')).toBeNull();
    expect(
      screen.getByRole('link', {
        name: 'Open deployment http://localhost:9080/',
      }),
    ).toBeTruthy();
    expect(screen.getByText('Required')).toBeTruthy();
  });

  it('names the tunnel of a tunnel deployment', () => {
    context.tunnel = {
      isEnabled: true,
      toHttp: () => undefined,
      fromHttp: () => ({
        name: 'my-tunnel',
        tunnelUrl: '',
        remoteUrl: 'localhost:9080',
        mode: 'standalone',
      }),
    };
    deployments.uri = 'https://tunnel.example.com/http/localhost/9080/';
    renderCard();

    expect(
      screen.getByRole('link', {
        name: 'Open deployment @my-tunnel localhost:9080',
      }),
    ).toBeTruthy();
    expect(screen.getByText('Tunnel')).toBeTruthy();
    expect(screen.getByText('my-tunnel')).toBeTruthy();
  });
});
