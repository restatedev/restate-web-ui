import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryErrorNotice } from './QueryErrorNotice';

const query = {
  data: undefined,
  dataUpdatedAt: 0,
  error: new Error('Failed to fetch'),
  isFetching: false,
  refetch: vi.fn(async () => undefined),
};

it('distinguishes a missing snapshot from a failed refresh and retries only that query', async () => {
  const user = userEvent.setup();
  const { rerender } = render(
    <QueryErrorNotice query={query} label="lock details" />,
  );
  expect(screen.getByText('Couldn’t load lock details')).toBeTruthy();
  expect(screen.queryByText(/Last updated/)).toBeNull();
  const toggle = screen.getByRole('button', {
    name: 'Couldn’t load lock details',
  });
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
  await user.click(toggle);
  expect(toggle.getAttribute('aria-expanded')).toBe('true');
  expect(screen.getByText('Failed to fetch')).toBeTruthy();
  const updated = new Date('2026-10-10T18:17:16Z');
  const cached = { ...query, data: {}, dataUpdatedAt: updated.getTime() };
  rerender(<QueryErrorNotice query={cached} label="lock details" />);
  expect(screen.getByText('Couldn’t refresh lock details')).toBeTruthy();
  expect(screen.getByRole('status').querySelector('time')?.dateTime).toBe(
    updated.toISOString(),
  );
  await user.click(screen.getByRole('button', { name: 'Retry lock details' }));
  expect(query.refetch).toHaveBeenCalledOnce();
  rerender(
    <QueryErrorNotice
      query={{ ...cached, isFetching: true }}
      label="lock details"
    />,
  );
  expect(
    screen
      .getByRole('button', { name: 'Retrying lock details' })
      .hasAttribute('disabled'),
  ).toBe(true);
  rerender(
    <QueryErrorNotice
      query={{ ...cached, error: null }}
      label="lock details"
    />,
  );
  expect(screen.queryByRole('status')).toBeNull();
});
