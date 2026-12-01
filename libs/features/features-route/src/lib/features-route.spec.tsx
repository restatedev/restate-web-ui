import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminBaseURLProvider } from '@restate/data-access-admin-api';
import { FeatureFlags } from '@restate/util-feature-flag';
import { setQueryClient } from '@restate/util-react-query';
import { features } from './features-route';

vi.mock('@restate/features-restate-context', () => ({
  useRestateContext: () => ({ status: 'HEALTHY' }),
}));

function renderLabs(version: object) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json(version)),
  );
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  setQueryClient(queryClient);
  render(
    <QueryClientProvider client={queryClient}>
      <AdminBaseURLProvider baseUrl="https://restate.test">
        <FeatureFlags>
          <features.Component />
        </FeatureFlags>
      </AdminBaseURLProvider>
    </QueryClientProvider>,
  );
}

const originalGetAnimations = Element.prototype.getAnimations;

describe('Restate UI Labs', () => {
  beforeEach(() => {
    Element.prototype.getAnimations = () => [];
  });
  afterEach(() => {
    if (originalGetAnimations) {
      Element.prototype.getAnimations = originalGetAnimations;
    } else {
      Reflect.deleteProperty(Element.prototype, 'getAnimations');
    }
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it('picks the query engine and shows the server default', async () => {
    renderLabs({
      version: '1.8.2',
      features: {},
      query_engine: { default_engine: 'v1', stats_tables: false },
    });

    expect(await screen.findByText('Server default: V1')).toBeTruthy();
    expect(
      screen
        .getByRole('radio', { name: 'Server default' })
        .getAttribute('aria-checked'),
    ).toBe('true');

    await userEvent.click(screen.getByRole('radio', { name: 'V2' }));
    expect(localStorage.getItem('QUERY_ENGINE')).toBe('v2');
    await waitFor(() =>
      expect(
        screen.getByRole('radio', { name: 'V2' }).getAttribute('aria-checked'),
      ).toBe('true'),
    );

    await userEvent.click(
      screen.getByRole('radio', { name: 'Server default' }),
    );
    expect(localStorage.getItem('QUERY_ENGINE')).toBeNull();
  });

  it('explains that older servers run every query on V1', async () => {
    renderLabs({ version: '1.8.1', features: {} });

    expect(
      await screen.findByText(/^Needs Restate 1\.8\.2 or newer\./),
    ).toBeTruthy();
    expect(
      screen.queryByRole('radiogroup', { name: 'Query engine' }),
    ).toBeNull();
  });
});
