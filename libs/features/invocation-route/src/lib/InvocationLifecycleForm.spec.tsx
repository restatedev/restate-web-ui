import type { components } from '@restate/data-access-admin-api-spec';
import { SnapshotTimeProvider } from '@restate/util-snapshot-time';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { InvocationFlowControlCard } from './InvocationFlowControlCard';

type InvocationV2 = components['schemas']['InvocationV2'];

vi.mock('@restate/data-access-admin-api-hooks', async (importOriginal) => ({
  ...(await importOriginal<
    typeof import('@restate/data-access-admin-api-hooks')
  >()),
  useGetCachedInvocationJournalWithInvocationV2: (id: string) => ({
    data: { id, status: 'suspended', journal: { entries: [] } },
  }),
}));

vi.mock('@restate/features-restate-context', async (importOriginal) => ({
  ...(await importOriginal<
    typeof import('@restate/features-restate-context')
  >()),
  useRestateContext: () => ({ isVersionGte: () => true }),
}));

vi.mock('@restate/features-codec', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@restate/features-codec')>()),
  useCodecRuntime: () => ({}),
}));

const base: InvocationV2 = {
  id: 'inv_1',
  created_at: '2026-01-01T00:00:00.000Z',
  modified_at: '2026-01-01T00:00:30.000Z',
  scheduled_at: '2026-01-01T00:00:00.000Z',
  invoked_by: 'ingress',
  status: 'suspended',
  target: 'ExampleService/run',
  target_handler_name: 'run',
  target_service_name: 'ExampleService',
  target_service_ty: 'service',
  vqueue_id: 'vq-example',
};
const suspended: InvocationV2 = {
  ...base,
  suspended_waiting_future_json: { Single: { SignalName: 'approve' } },
  vqueue: {
    vqueue_id: 'vq-example',
    stage: 'suspended',
    status: 'suspended',
    first_attempt_at: '2026-01-01T00:00:01.000Z',
    latest_attempt_at: '2026-01-01T00:00:01.000Z',
    transitioned_at: '2026-01-01T00:00:02.000Z',
    num_attempts: 1,
  },
};
const running: InvocationV2 = {
  ...base,
  status: 'running',
  vqueue: {
    vqueue_id: 'vq-example',
    stage: 'running',
    status: 'started',
    first_attempt_at: '2026-01-01T00:00:01.000Z',
    latest_attempt_at: '2026-01-01T00:00:30.000Z',
    transitioned_at: '2026-01-01T00:00:30.000Z',
    num_attempts: 2,
  },
};

function openForm() {
  let show: (next: InvocationV2) => void = () => undefined;
  function LiveCard() {
    const [invocation, setInvocation] = useState(suspended);
    show = setInvocation;
    return (
      <SnapshotTimeProvider
        lastSnapshot={new Date('2026-01-01T00:01:00.000Z').getTime()}
      >
        <InvocationFlowControlCard invocation={invocation} />
      </SnapshotTimeProvider>
    );
  }
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider
        router={createMemoryRouter([{ path: '/', element: <LiveCard /> }])}
      />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'awaiting 1 entry' }));
  fireEvent.click(screen.getByRole('button', { name: 'Complete…' }));
  fireEvent.click(screen.getByRole('radio', { name: /Reject/ }));
  fireEvent.change(screen.getByPlaceholderText('Failure message'), {
    target: { value: 'mine' },
  });
  return (next: InvocationV2) => act(() => show(next));
}

describe('a Complete form opened from the Lifecycle card', () => {
  it('keeps its text when the invocation resumes', () => {
    const update = openForm();

    update(running);

    expect(screen.queryByRole('button', { name: 'Complete…' })).toBeNull();
    expect(screen.getByDisplayValue('mine')).toBeTruthy();
  });

  it('closes when the page shows another invocation', () => {
    const update = openForm();

    update({ ...suspended, id: 'inv_2' });

    expect(screen.queryByDisplayValue('mine')).toBeNull();
  });
});
