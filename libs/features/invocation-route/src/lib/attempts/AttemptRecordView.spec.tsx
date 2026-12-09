import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { ATTEMPT_FIXTURES } from './attemptFixtures';
import { buildAttemptRecord } from './attemptRecord';
import { AttemptRecordView } from './AttemptRecordView';

vi.mock('@restate/data-access-admin-api-hooks', () => ({
  useServiceCatalog: () => ({ data: new Map() }),
}));

function renderFixture(id: string) {
  const item = ATTEMPT_FIXTURES.find((fixture) => fixture.id === id);
  if (!item) {
    throw new Error(id);
  }
  const record = buildAttemptRecord(item.rows, {
    now: Date.parse(item.now),
    createdAt: item.invocation.created_at,
    completedAt: item.invocation.completed_at,
    isCompleted: Boolean(item.invocation.completed_at),
  });
  return render(
    <MemoryRouter>
      <AttemptRecordView record={record} title={item.invocation.target} />
    </MemoryRouter>,
  );
}

describe('AttemptRecordView', () => {
  it('lays the attempts out on one timeline, each with what started and ended it', () => {
    const { container } = renderFixture('checkout');
    expect(screen.getByRole('table', { name: 'Timeline' })).toBeTruthy();
    expect(container.querySelectorAll('[data-attempt-row]')).toHaveLength(2);
    expect(screen.getAllByText('Cart/alice/checkout').length).toBeGreaterThan(
      0,
    );
    const first = within(
      container.querySelector('[data-attempt-row="1"]') as HTMLElement,
    );
    const second = within(
      container.querySelector('[data-attempt-row="2"]') as HTMLElement,
    );
    expect(first.getByText('First attempt')).toBeTruthy();
    expect(
      second.getByText(/Woken by the result of call “reserve”/),
    ).toBeTruthy();
    expect(screen.getByText('Suspended')).toBeTruthy();
    expect(screen.getByText('Returned')).toBeTruthy();
  });

  it('opens a row to show its payloads and results', () => {
    const { container } = renderFixture('checkout');
    expect(container.querySelector('[data-node-detail]')).toBeNull();
    for (const toggle of screen.getAllByRole('button', { expanded: false })) {
      if (toggle.closest('[data-attempt-row]')) continue;
      fireEvent.click(toggle);
    }
    expect(screen.getByText('{"reserved":true}')).toBeTruthy();
    expect(screen.getByText(/binary · 12 B/)).toBeTruthy();
    expect(screen.getAllByText(/no result in this attempt · #4/).length).toBe(
      1,
    );
  });

  it('marks attempts that never started', () => {
    renderFixture('retries');
    expect(screen.getByText('Start not recorded')).toBeTruthy();
    expect(screen.getByText(/ended before the handler started/)).toBeTruthy();
  });
});
