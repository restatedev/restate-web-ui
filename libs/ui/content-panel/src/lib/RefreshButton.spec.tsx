import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RefreshButton } from './RefreshButton';

it('explains refresh on keyboard focus and blocks duplicate requests while busy', async () => {
  const user = userEvent.setup();
  const props = {
    label: 'Refresh journal',
    busyLabel: 'Refreshing journal',
    onClick: vi.fn(),
  };
  const { rerender } = render(<RefreshButton {...props} isFetching={false} />);
  await user.tab();
  expect((await screen.findByRole('tooltip')).textContent).toBe(props.label);
  await user.keyboard('{Enter}');
  expect(props.onClick).toHaveBeenCalledOnce();
  rerender(<RefreshButton {...props} isFetching />);
  const button = screen.getByRole('button', { name: props.busyLabel });
  expect(button.getAttribute('aria-busy')).toBe('true');
  await user.click(button);
  expect(props.onClick).toHaveBeenCalledOnce();
});
