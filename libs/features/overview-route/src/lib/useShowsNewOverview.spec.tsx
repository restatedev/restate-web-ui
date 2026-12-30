import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FeatureFlags } from '@restate/util-feature-flag';
import { useShowsNewOverview } from './useShowsNewOverview';

const { useReadsInvocationEntryIndexesMock } = vi.hoisted(() => ({
  useReadsInvocationEntryIndexesMock: vi.fn(),
}));

const context = vi.hoisted(() => ({ scope: undefined as string | undefined }));

vi.mock('@restate/features-restate-context', () => ({
  useRestateContext: () => context,
}));

vi.mock('@restate/data-access-admin-api-hooks', () => ({
  useReadsInvocationEntryIndexes: useReadsInvocationEntryIndexesMock,
}));

function Probe() {
  return <div>{useShowsNewOverview() ? 'new' : 'main'}</div>;
}

describe('useShowsNewOverview', () => {
  afterEach(() => {
    context.scope = undefined;
    localStorage.clear();
  });

  it.each([
    [true, true, 'new'],
    [true, false, 'main'],
    [false, true, 'main'],
    [false, false, 'main'],
  ])(
    'with entry indexes %s and the flag %s shows the %s Overview',
    async (readsEntryIndexes, flagOn, overview) => {
      useReadsInvocationEntryIndexesMock.mockReturnValue(readsEntryIndexes);
      if (flagOn) localStorage.setItem('FEATURE_NEW_OVERVIEW', 'true');

      render(
        <FeatureFlags>
          <Probe />
        </FeatureFlags>,
      );
      await act(() => Promise.resolve());

      expect(screen.getByText(overview)).toBeTruthy();
    },
  );

  it('stays off inside a scope', async () => {
    context.scope = 'acme.eu';
    useReadsInvocationEntryIndexesMock.mockReturnValue(true);
    localStorage.setItem('FEATURE_NEW_OVERVIEW', 'true');

    render(
      <FeatureFlags>
        <Probe />
      </FeatureFlags>,
    );
    await act(() => Promise.resolve());

    expect(screen.getByText('main')).toBeTruthy();
  });
});
