import { renderHook } from '@testing-library/react';
import { useSchema } from './useSchema';

const { features } = vi.hoisted(() => ({ features: new Set<string>() }));

vi.mock('@restate/data-access-admin-api', () => ({
  useFeatures: () => features,
}));

vi.mock('@restate/data-access-admin-api-hooks', () => ({
  useListDeployments: () => ({
    data: { deployments: new Map(), sortedServiceNames: [] },
    isPending: false,
  }),
  useListServices: () => ({ data: new Map(), isPending: false }),
  useListSubscriptions: () => ({
    data: { subscriptions: [] },
    isPending: false,
  }),
  useServiceRoutes: () => ({ allTags: ['beta', 'canary'] }),
}));

describe('useSchema', () => {
  beforeEach(() => features.clear());

  it('offers the VQueue filter', () => {
    const { result } = renderHook(() => useSchema());

    expect(result.current.schema).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: 'vqueue_id', label: 'VQueue' }),
      ]),
    );
  });

  it('offers the deployment tag filter only on servers that record tags', () => {
    const { result, rerender } = renderHook(() => useSchema());
    expect(
      result.current.schema.find(({ id }) => id === 'deployment_tag'),
    ).toBeUndefined();

    features.add('sys_invocation_status.deployment_tag');
    rerender();

    expect(
      result.current.schema.find(({ id }) => id === 'deployment_tag'),
    ).toEqual(
      expect.objectContaining({
        label: 'Deployment tag',
        type: 'STRING_LIST',
        operations: [
          { value: 'IN', label: 'is' },
          { value: 'NOT_IN', label: 'is not' },
        ],
        options: [
          { label: 'beta', value: 'beta' },
          { label: 'canary', value: 'canary' },
        ],
      }),
    );
  });
});
