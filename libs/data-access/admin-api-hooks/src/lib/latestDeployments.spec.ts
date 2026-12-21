import { describe, expect, it } from 'vitest';
import type { Deployment } from '@restate/data-access-admin-api-spec';
import {
  isNewerThanLatest,
  withLatestDeployments,
  type ListDeploymentsDataValue,
  type ListDeploymentsServiceData,
} from './latestDeployments';

function serviceData(
  revisions: Record<number, string[]>,
): ListDeploymentsServiceData {
  const revisionsSet = new Set(Object.keys(revisions).map(Number));
  return {
    deployments: revisions,
    revisionsSet,
    sortedRevisions: Array.from(revisionsSet).sort((a, b) => b - a),
  };
}

const data: ListDeploymentsDataValue = {
  deployments: new Map([
    ['dp_old', { id: 'dp_old' } as Deployment],
    ['dp_v1', { id: 'dp_v1' } as Deployment],
    ['dp_v2', { id: 'dp_v2' } as Deployment],
  ]),
  services: new Map([
    ['Greeter', serviceData({ 1: ['dp_old'], 2: ['dp_v1'], 3: ['dp_v2'] })],
    ['Recommendations', serviceData({ 1: ['dp_v2'] })],
  ]),
  sortedServiceNames: ['Greeter', 'Recommendations'],
};

const READY = { isCatalogReady: true, canGuessHighest: false };

describe('withLatestDeployments', () => {
  it('takes the latest deployment from the server, not the highest revision', () => {
    const result = withLatestDeployments(
      data,
      new Map([
        ['Greeter', { deployment_id: 'dp_v1', revision: 2 }],
        ['Recommendations', { deployment_id: 'dp_v2', revision: 1 }],
      ]),
      READY,
    );

    expect(result?.services.get('Greeter')).toMatchObject({
      latestRevision: 2,
      latestDeploymentId: 'dp_v1',
    });
    expect(result?.roles?.get('dp_v2')).toEqual({
      latestFor: ['Recommendations'],
      newerFor: ['Greeter'],
      olderFor: [],
    });
    expect(result?.roles?.get('dp_old')).toEqual({
      latestFor: [],
      newerFor: [],
      olderFor: ['Greeter'],
    });
  });

  it('marks a deployment newer than the latest for all its services', () => {
    const result = withLatestDeployments(
      {
        ...data,
        services: new Map([
          ['Greeter', serviceData({ 2: ['dp_v1'], 3: ['dp_v2'] })],
        ]),
      },
      new Map([['Greeter', { deployment_id: 'dp_v1', revision: 2 }]]),
      READY,
    );

    expect(isNewerThanLatest(result?.roles?.get('dp_v2'))).toBe(true);
    expect(isNewerThanLatest(result?.roles?.get('dp_v1'))).toBe(false);
  });

  it('counts a deployment newer for one service and latest for another as newer', () => {
    const result = withLatestDeployments(
      data,
      new Map([
        ['Greeter', { deployment_id: 'dp_v1', revision: 2 }],
        ['Recommendations', { deployment_id: 'dp_v2', revision: 1 }],
      ]),
      READY,
    );

    expect(isNewerThanLatest(result?.roles?.get('dp_v2'))).toBe(true);
  });

  it('leaves roles unknown until the server names the latest', () => {
    const result = withLatestDeployments(
      data,
      new Map([['Greeter', { deployment_id: 'dp_v1', revision: 2 }]]),
      { isCatalogReady: false, canGuessHighest: false },
    );

    expect(result?.roles).toBeUndefined();
    expect(result?.services.get('Greeter')).not.toHaveProperty(
      'latestRevision',
    );
  });

  it('leaves roles unknown when a service is missing from the server answer', () => {
    const result = withLatestDeployments(
      data,
      new Map([['Greeter', { deployment_id: 'dp_v1', revision: 2 }]]),
      READY,
    );

    expect(result?.roles).toBeUndefined();
  });

  it('rejects a catalog revision that belongs to a different deployment', () => {
    const result = withLatestDeployments(
      data,
      new Map([
        ['Greeter', { deployment_id: 'dp_other', revision: 2 }],
        ['Recommendations', { deployment_id: 'dp_v2', revision: 1 }],
      ]),
      READY,
    );
    expect(result?.roles).toBeUndefined();
  });

  it('uses the highest revision on servers without promote', () => {
    const result = withLatestDeployments(data, new Map(), {
      isCatalogReady: false,
      canGuessHighest: true,
    });

    expect(result?.services.get('Greeter')).toMatchObject({
      latestRevision: 3,
      latestDeploymentId: 'dp_v2',
    });
    expect(isNewerThanLatest(result?.roles?.get('dp_v2'))).toBe(false);
  });

  it('ignores a stale catalog on servers without promote', () => {
    const result = withLatestDeployments(
      data,
      new Map([
        ['Greeter', { deployment_id: 'dp_v1', revision: 2 }],
        ['Recommendations', { deployment_id: 'dp_v2', revision: 1 }],
      ]),
      { isCatalogReady: true, canGuessHighest: true },
    );

    expect(result?.services.get('Greeter')).toMatchObject({
      latestRevision: 3,
      latestDeploymentId: 'dp_v2',
    });
    expect(isNewerThanLatest(result?.roles?.get('dp_v2'))).toBe(false);
  });

  it('keeps a result per data object when callers alternate', () => {
    const catalog = new Map([
      ['Greeter', { deployment_id: 'dp_v1', revision: 2 }],
      ['Recommendations', { deployment_id: 'dp_v2', revision: 1 }],
    ]);
    const otherData: ListDeploymentsDataValue = {
      ...data,
      deployments: new Map(data.deployments),
    };

    const first = withLatestDeployments(data, catalog, READY);
    const other = withLatestDeployments(otherData, catalog, READY);

    expect(withLatestDeployments(data, catalog, READY)).toBe(first);
    expect(withLatestDeployments(otherData, catalog, READY)).toBe(other);
  });

  it('does not change the cached data', () => {
    withLatestDeployments(
      data,
      new Map([['Greeter', { deployment_id: 'dp_v1', revision: 2 }]]),
      READY,
    );

    expect(data.services.get('Greeter')).not.toHaveProperty('latestRevision');
  });
});
