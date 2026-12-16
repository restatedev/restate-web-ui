import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { components } from '@restate/data-access-admin-api-spec';
import { Triage } from './Triage';
import type { Snapshot } from './triageModel';

const { read } = vi.hoisted(() => ({ read: vi.fn() }));

vi.mock('../EngineCluster', () => ({ EngineCore: () => null }));
vi.mock('@restate/features-status-chart', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@restate/features-status-chart')>()),
  StatusArcEcharts: () => null,
}));
vi.mock('@restate/features-restate-context', () => ({
  useRestateContext: () => ({ baseUrl: '/ui' }),
}));
vi.mock('@restate/data-access-admin-api', () => ({
  useAdminBaseUrl: () => '/admin',
  useAPIStatus: () => true,
  useQueryHandlerFeatures: () =>
    new Set([
      'indexes',
      'query_engine_v2_default',
      'query_engine.stats_tables',
    ]),
  adminApi: (
    _type: string,
    _path: string,
    _method: string,
    { body }: { body: components['schemas']['TriageRequest'] },
  ) => ({
    queryKey: ['triage', body],
    queryFn: () => read(body.check),
  }),
}));
vi.mock('@restate/data-access-admin-api-hooks', () => ({
  useServiceCatalog: () => ({ data: new Map(), refetch: vi.fn() }),
  useListDeployments: () => ({
    data: { deployments: new Map(), services: new Map() },
    isSuccess: true,
    refetch: vi.fn(),
  }),
}));

function renderPage() {
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/overview?view=triage']}>
        <Triage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function stats(n: number, partial = false): Snapshot {
  return {
    stats: [
      {
        service_name: 'Ledger',
        handler: 'post',
        stage: 'inbox',
        status: 'new',
        num_entries: 1,
      },
      {
        service_name: 'Ledger',
        handler: 'settle',
        stage: 'paused',
        status: 'paused',
        num_entries: 1,
      },
      {
        service_name: 'Other',
        handler: 'run',
        stage: 'finished',
        status: 'succeeded',
        num_entries: n - 2,
      },
    ],
    partial,
  };
}

describe('Overview query budget', () => {
  let response: Snapshot;
  afterEach(() => {
    vi.unstubAllGlobals();
  });
  beforeEach(() => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe = vi.fn();
        unobserve = vi.fn();
        disconnect = vi.fn();
      },
    );
    read.mockReset().mockImplementation(async (check: string) => {
      if (check === 'services') return response;
      if (check === 'inbox')
        return {
          partial: false,
          end: '2026-01-01T12:00:00Z',
          queues: [
            {
              id: 'vq_1',
              service: 'Ledger',
              key: 'A',
              future: 0,
              due: [
                {
                  entry_id: 'inv_1',
                  canonical_id: 'inv_1_10',
                  status: 'new',
                  transitioned_at: '2026-01-01T11:00:00Z',
                },
              ],
            },
          ],
        };
      return { partial: false, stats: [] };
    });
  });
  it.each([stats(3000000), stats(20, true)])(
    'only reads counters until the requested check is chosen %#',
    async (data) => {
      response = data;
      renderPage();
      await screen.findByText('Detailed checks are on demand');
      expect(read.mock.calls.map(([id]) => id).sort()).toEqual([
        'deployments',
        'services',
      ]);
      fireEvent.click(screen.getByRole('button', { name: 'Check inbox' }));
      await waitFor(() => expect(read).toHaveBeenCalledWith('inbox'));
      expect(read).not.toHaveBeenCalledWith('recent');
      expect(read).not.toHaveBeenCalledWith('examples');
    },
  );
  it('shows the share of the status across handlers only with complete counts', async () => {
    response = stats(3000000);
    response.stats?.push({
      service_name: 'Other',
      handler: 'send',
      stage: 'paused',
      status: 'paused',
      num_entries: 3,
    });
    renderPage();
    await screen.findByText('75% of all paused calls');
    expect(screen.getByText('25% of all paused calls')).toBeTruthy();
    response = { ...response, partial: true };
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await screen.findByText(/Stats truncated/);
    expect(screen.queryByText(/of all paused calls/)).toBeNull();
    expect(screen.queryByText(/%$/)).toBeNull();
    expect(read.mock.calls.map(([id]) => id).sort()).toEqual([
      'deployments',
      'deployments',
      'services',
      'services',
    ]);
  });
  it('avoids automatic detail queries when even a small stats read is slow', async () => {
    const now = vi.spyOn(performance, 'now');
    response = stats(20);
    read.mockImplementation(async (check: string) => {
      if (check === 'services') now.mockReturnValue(performance.now() + 4000);
      return check === 'services' ? response : { stats: [], partial: false };
    });
    try {
      renderPage();
      await screen.findByText(/Slow stats read/);
      expect(read.mock.calls.map(([id]) => id).sort()).toEqual([
        'deployments',
        'services',
      ]);
    } finally {
      now.mockRestore();
    }
  });
  it('checks size again before refreshing details and removes obsolete queue snapshots', async () => {
    response = stats(20);
    renderPage();
    await screen.findByRole('button', { name: 'Ledger / A · 1 due' });
    expect(read).toHaveBeenCalledWith('recent');
    read.mockClear();
    response = stats(3000000);
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await screen.findByText('Detailed checks are on demand');
    expect(read.mock.calls.map(([id]) => id).sort()).toEqual([
      'deployments',
      'services',
    ]);
    response = { stats: [], partial: false };
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await screen.findByText('Inbox empty');
    expect(
      screen.queryByRole('button', { name: 'Ledger / A · 1 due' }),
    ).toBeNull();
  });
});
