import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import {
  DeploymentStatusBadge,
  deploymentLifecycleNote,
} from './DeploymentStatusBadge';
import {
  type DeploymentLifecycle,
  getDeploymentLifecycle,
  getServiceLifecycle,
} from './lifecycle';

const server = vi.hoisted(() => ({ adminApiVersion: 5 as number | undefined }));

vi.mock('@restate/features-restate-context', () => ({
  useRestateContext: () => ({ adminApiVersion: server.adminApiVersion }),
}));

afterEach(cleanup);

const latest: DeploymentLifecycle = {
  status: 'latest',
  latestFor: ['Greeter'],
  newerFor: [],
  olderFor: [],
};

it.each([
  [6, true],
  [5, false],
  [undefined, false],
])('shows Latest next to Active on Admin API %s: %s', (version, shown) => {
  server.adminApiVersion = version;
  render(<DeploymentStatusBadge lifecycle={latest} showLatest />);
  expect(screen.getByText('Active')).toBeTruthy();
  expect(Boolean(screen.queryByText('Latest'))).toBe(shown);
});

const staged = { latestFor: [], newerFor: ['Greeter', 'Agent'], olderFor: [] };

it('shows a green dot and names the services of a staged deployment', () => {
  const lifecycle = getDeploymentLifecycle(staged, false);
  const { container } = render(<DeploymentStatusBadge lifecycle={lifecycle} />);
  expect(screen.getByText('Staged')).toBeTruthy();
  expect(container.querySelector('.bg-success')).toBeTruthy();
  expect(deploymentLifecycleNote(lifecycle)).toBe(
    'Newer than the latest for Agent and Greeter, so only requests with its version header run here',
  );
});

it('says when a staged deployment is the latest for another service', () => {
  const lifecycle = getServiceLifecycle(
    { latestFor: ['Recommendations'], newerFor: ['Greeter'], olderFor: [] },
    'Greeter',
    false,
  );
  expect(deploymentLifecycleNote(lifecycle)).toBe(
    "Newer than the latest for Greeter, so only requests with its version header run here. It's the latest for Recommendations.",
  );
});

it('names the services a deployment is the latest for', () => {
  const role = { latestFor: ['Greeter', 'Agent'], newerFor: [], olderFor: [] };
  expect(deploymentLifecycleNote(getDeploymentLifecycle(role, false))).toBe(
    'New invocations of Agent and Greeter run here',
  );
});
