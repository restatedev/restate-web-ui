import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { DeploymentStatusBadge } from './DeploymentStatusBadge';
import type { DeploymentLifecycle } from './lifecycle';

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
  servicesCount: 1,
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
