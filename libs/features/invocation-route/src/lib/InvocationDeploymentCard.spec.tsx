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

const deployments = vi.hoisted(() => ({ uri: '' }));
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

function renderCard() {
  render(
    <MemoryRouter>
      <InvocationDeploymentCard invocation={invocation} />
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
