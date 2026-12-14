import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { InvocationDuration } from './InvocationDuration';
import { InvocationTableLookContext } from './InvocationTableLook';

describe('InvocationDuration', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('only formats the exact range on hover in the compact table', async () => {
    const user = userEvent.setup();
    const range = vi.spyOn(Intl.DateTimeFormat.prototype, 'formatRange');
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

    expect(range).not.toHaveBeenCalled();
    await user.hover(screen.getByText('1m'));
    const tooltip = await screen.findByRole('tooltip');
    expect(tooltip.textContent).toContain('Duration');
    expect(range).toHaveBeenCalledWith(
      new Date(invocation.created_at),
      new Date(invocation.completed_at),
    );
  });
});
