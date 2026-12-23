import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { DeploymentStatusBadge } from './DeploymentStatusBadge';
import { DeploymentStatusDetails } from './DeploymentStatusDetails';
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

it.each([
  ['all of its services', [], [], 'Staged'],
  ['all but a new one', ['Orders'], [], 'Staged for 2 of 3'],
  ['all but an older one', [], ['Batch'], 'Staged for 2 of 3'],
])('counts the services when staged for %s', (_, latestFor, olderFor, text) => {
  server.adminApiVersion = 6;
  const lifecycle = getDeploymentLifecycle(
    { ...staged, latestFor, olderFor },
    false,
  );
  render(<DeploymentStatusBadge lifecycle={lifecycle} showLatest />);
  expect(screen.getByText(text)).toBeTruthy();
  expect(screen.queryByText('Latest')).toBeNull();
});

it('shows a green dot for a staged deployment', () => {
  const { container } = render(
    <DeploymentStatusBadge lifecycle={getDeploymentLifecycle(staged, false)} />,
  );
  expect(screen.getByText('Staged')).toBeTruthy();
  expect(container.querySelector('.bg-success')).toBeTruthy();
});

function readDetails(lifecycle: DeploymentLifecycle) {
  const { container } = render(
    <DeploymentStatusDetails lifecycle={lifecycle} />,
  );
  return {
    summary: container.querySelector('p')?.textContent,
    facts: Array.from(container.querySelectorAll('dt'), (label) => [
      label.textContent,
      ...Array.from(
        label.nextElementSibling?.children ?? [],
        (row) => row.textContent,
      ),
    ]),
  };
}

const none = { latestFor: [], newerFor: [], olderFor: [] };

it.each([
  [
    'the latest',
    { ...none, latestFor: ['Greeter', 'Agent'] },
    'Runs new invocations',
    [['Latest for', 'Agent', 'Greeter']],
  ],
  [
    'the latest only for some services',
    { ...none, latestFor: ['Agent'], olderFor: ['Greeter'] },
    'Runs new invocations',
    [
      ['Latest for', 'Agent'],
      ['Older for', 'Greeter'],
    ],
  ],
  [
    'staged',
    staged,
    'Runs only requests with its version header',
    [['Staged for', 'Agent', 'Greeter']],
  ],
  [
    'staged and the latest for a new service',
    { ...none, latestFor: ['Orders'], newerFor: ['Greeter'] },
    'Runs requests with its version header',
    [
      ['Latest for', 'Orders'],
      ['Staged for', 'Greeter'],
    ],
  ],
  [
    'staged for many services',
    { ...none, newerFor: ['A', 'B', 'C', 'D', 'E', 'F'] },
    'Runs only requests with its version header',
    [['Staged for', 'A', 'B', 'C', 'D', 'and 2 more']],
  ],
  [
    'older with unfinished invocations',
    { ...none, olderFor: ['Greeter'] },
    'Finishes its remaining invocations',
    [],
  ],
])('explains a deployment that is %s', (_, role, summary, facts) => {
  expect(readDetails(getDeploymentLifecycle(role, false))).toEqual({
    summary,
    facts,
  });
});

it('leaves out the service on its own page and names the others', () => {
  const role = { ...none, latestFor: ['Orders'], newerFor: ['Greeter'] };
  expect(readDetails(getServiceLifecycle(role, 'Greeter', false))).toEqual({
    summary: 'Runs requests with its version header',
    facts: [['Latest for', 'Orders']],
  });
});
