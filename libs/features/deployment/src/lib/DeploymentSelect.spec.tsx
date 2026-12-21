import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DeploymentSelect } from './DeploymentSelect';

const context = vi.hoisted(() => ({ tunnel: undefined as unknown }));
vi.mock('@restate/features-restate-context', async (importOriginal) => ({
  ...(await importOriginal<
    typeof import('@restate/features-restate-context')
  >()),
  useRestateContext: () => ({
    baseUrl: '',
    tunnel: context.tunnel,
    adminApiVersion: 6,
  }),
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
            uri: 'http://localhost:9080/',
            version_id: 'app-v1',
            services: [{ name: 'Greeter', revision: 1 }],
          },
        ],
        [
          'dp_2',
          {
            id: 'dp_2',
            uri: 'http://localhost:9081/',
            version_id: 'app-v2',
            services: [{ name: 'Greeter', revision: 2 }],
          },
        ],
      ]),
      services: new Map([
        [
          'Greeter',
          {
            sortedRevisions: [2, 1],
            deployments: { 1: ['dp_1'], 2: ['dp_2'] },
            latestDeploymentId: 'dp_1',
          },
        ],
      ]),
      roles: new Map([
        ['dp_1', { latestFor: ['Greeter'], newerFor: [] }],
        ['dp_2', { latestFor: [], newerFor: ['Greeter'] }],
      ]),
    },
  }),
}));

const originalScrollTo = Element.prototype.scrollTo;

beforeEach(() => {
  Element.prototype.scrollTo = vi.fn();
});

afterEach(() => {
  Element.prototype.scrollTo = originalScrollTo;
  context.tunnel = undefined;
});

function renderSelect(onChange = vi.fn()) {
  render(
    <DeploymentSelect
      serviceName="Greeter"
      label="Deployment"
      onChange={onChange}
    />,
  );
  return screen.getByRole('button', { name: /Deployment/ });
}

it('starts on the latest and lists a staged deployment by its version ID', async () => {
  const user = userEvent.setup();
  const onChange = vi.fn();
  const trigger = renderSelect(onChange);

  expect(within(trigger).getByText('http://localhost:9080/')).toBeTruthy();
  expect(within(trigger).getByText('app-v1')).toBeTruthy();
  expect(within(trigger).getByText('Latest')).toBeTruthy();

  await user.click(trigger);
  const staged = screen.getByRole('option', { name: /app-v2/ });
  expect(within(staged).getByText('Staged')).toBeTruthy();
  await user.click(staged);

  expect(onChange).toHaveBeenCalledWith('dp_2');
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
  const trigger = renderSelect();

  expect(within(trigger).getByText('my-tunnel')).toBeTruthy();
  expect(within(trigger).getByText('localhost:9080')).toBeTruthy();
});
