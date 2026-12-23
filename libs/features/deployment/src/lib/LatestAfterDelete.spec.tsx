import type { ListDeploymentsDataValue } from '@restate/data-access-admin-api-hooks';
import { expect, it } from 'vitest';
import { getLatestAfterDelete } from './LatestAfterDelete';

function data(
  services: Record<string, { latest?: string; revisions: string[][] }>,
): ListDeploymentsDataValue {
  return {
    deployments: new Map(),
    sortedServiceNames: Object.keys(services),
    services: new Map(
      Object.entries(services).map(([name, { latest, revisions }]) => {
        const numbers = revisions.map((_, index) => revisions.length - index);
        return [
          name,
          {
            deployments: Object.fromEntries(
              revisions.map((ids, index) => [numbers[index], ids]),
            ),
            sortedRevisions: numbers,
            revisionsSet: new Set(numbers),
            latestDeploymentId: latest,
          },
        ];
      }),
    ),
  };
}

const deployments = data({
  'acme.Cart': {
    latest: 'dp_v2',
    revisions: [['dp_v3'], ['dp_v2'], ['dp_v1']],
  },
  'acme.Checkout': { latest: 'dp_v2', revisions: [['dp_v2'], ['dp_v1']] },
  'acme.Emails': { latest: 'dp_v2', revisions: [['dp_v2']] },
  'acme.Audit': { latest: 'dp_v2', revisions: [['dp_v2']] },
  'acme.Search': { revisions: [['dp_v2'], ['dp_v1']] },
});

it('names the highest revision that stays, even one that is only staged', () => {
  const { nextLatest, leftEmpty } = getLatestAfterDelete(deployments, [
    'dp_v2',
  ]);

  expect([...nextLatest]).toEqual([
    ['dp_v3', ['acme.Cart']],
    ['dp_v1', ['acme.Checkout']],
  ]);
  expect(leftEmpty).toEqual(['acme.Audit', 'acme.Emails']);
});

it('skips every deployment that is deleted together with the latest', () => {
  const { nextLatest, leftEmpty } = getLatestAfterDelete(deployments, [
    'dp_v3',
    'dp_v2',
  ]);

  expect([...nextLatest]).toEqual([['dp_v1', ['acme.Cart', 'acme.Checkout']]]);
  expect(leftEmpty).toEqual(['acme.Audit', 'acme.Emails']);
});

it('has nothing to say when the latest stays', () => {
  const { nextLatest, leftEmpty } = getLatestAfterDelete(deployments, [
    'dp_v1',
    'dp_v3',
  ]);

  expect(nextLatest.size).toBe(0);
  expect(leftEmpty).toEqual([]);
});
