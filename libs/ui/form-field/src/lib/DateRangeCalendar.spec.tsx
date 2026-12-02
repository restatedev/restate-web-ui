import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DateRangeCalendar } from './DateRangeCalendar';

describe('DateRangeCalendar', () => {
  it('opens on the selected month and returns the picked day', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <DateRangeCalendar
        aria-label="To day"
        value={new Date(2026, 10, 26)}
        range={{ start: new Date(2026, 10, 24), end: new Date(2026, 10, 26) }}
        maxValue={new Date(2026, 11, 2)}
        onChange={onChange}
      />,
    );

    expect(
      screen.getByRole('application', { name: 'To day, November 2026' }),
    ).toBeTruthy();
    await user.click(screen.getByRole('button', { name: /November 25, 2026/ }));
    expect(onChange).toHaveBeenCalledWith(new Date(2026, 10, 25));
  });

  it('disables days after maxValue', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <DateRangeCalendar
        aria-label="From day"
        value={new Date(2026, 10, 26)}
        maxValue={new Date(2026, 10, 27)}
        onChange={onChange}
      />,
    );

    const day = screen.getByRole('button', { name: /November 28, 2026/ });
    expect(day.getAttribute('aria-disabled')).toBe('true');
    await user.click(day);
    expect(onChange).not.toHaveBeenCalled();
  });
});
