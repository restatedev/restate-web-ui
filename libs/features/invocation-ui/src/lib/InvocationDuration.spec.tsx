import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { InvocationDuration } from './InvocationDuration';
import { InvocationTableLookContext } from './InvocationTableLook';

describe('InvocationDuration', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('only formats the exact times on hover in the compact table', async () => {
    const user = userEvent.setup();
    const format = vi.spyOn(Date.prototype, 'toISOString');
    const invocation = {
      created_at: '2026-08-17T12:00:00Z',
      completed_at: '2026-08-17T12:01:02Z',
      duration: 'PT1M2S',
    };
    render(
      <InvocationTableLookContext.Provider value="compact">
        <InvocationDuration invocation={invocation} />
      </InvocationTableLookContext.Provider>,
    );

    expect(format).not.toHaveBeenCalled();
    await user.hover(screen.getByText('1m'));
    const tooltip = await screen.findByRole('tooltip');
    expect(format).toHaveBeenCalled();
    expect(tooltip.textContent).toMatch(/Created.*12:00:00/);
    expect(tooltip.textContent).toMatch(/Completed.*12:01:02/);
    expect(tooltip.textContent).toContain('Duration1m 2s');
  });

  it('counts a delayed invocation from its planned start, like the cell', async () => {
    const user = userEvent.setup();
    render(
      <InvocationDuration
        invocation={{
          created_at: '2026-08-17T12:00:00Z',
          completed_at: '2026-08-17T20:00:02Z',
          duration: 'PT2S',
        }}
      />,
    );

    await user.hover(screen.getByText('2s'));
    const tooltip = await screen.findByRole('tooltip');
    expect(tooltip.textContent).toMatch(/Scheduled for.*8:00:00/);
    expect(tooltip.textContent).toMatch(/Completed.*8:00:02/);
    expect(tooltip.textContent).toContain('Duration2s');
    expect(tooltip.textContent).not.toContain('Created');
  });

  it('agrees with the cell after a delay shorter than a second', async () => {
    const user = userEvent.setup();
    render(
      <InvocationDuration
        invocation={{
          created_at: '2026-08-17T12:00:00.000Z',
          completed_at: '2026-08-17T12:00:00.757Z',
          duration: 'PT0.049S',
        }}
      />,
    );

    await user.hover(screen.getByText('49ms'));
    const tooltip = await screen.findByRole('tooltip');
    expect(tooltip.textContent).toMatch(/Scheduled for.*12:00:00\.708/);
    expect(tooltip.textContent).toContain('Duration49ms');
  });

  it('counts an unfinished delayed invocation from its planned start too', async () => {
    const user = userEvent.setup();
    render(
      <InvocationDuration
        invocation={{
          created_at: '2026-08-17T12:00:00Z',
          scheduled_start_at: '2026-08-17T20:00:00Z',
          duration: 'PT5S',
        }}
      />,
    );

    await user.hover(screen.getByText('5s'));
    const tooltip = await screen.findByRole('tooltip');
    expect(tooltip.textContent).toMatch(/Scheduled for.*8:00:00/);
    expect(tooltip.textContent).toContain('Duration5s so far');
    expect(tooltip.textContent).not.toContain('Created');
  });
});
