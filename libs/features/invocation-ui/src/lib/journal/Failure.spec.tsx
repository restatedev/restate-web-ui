import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { Failure } from './Failure';

it('links to a failing child command without inheriting the parent journal filters', async () => {
  const user = userEvent.setup();
  render(
    <MemoryRouter initialEntries={['/invocations/inv_parent?detail=all']}>
      <Failure
        isRetrying
        invocationId="inv_child"
        commandIndex={4}
        kind="journal-mismatch"
        message="Unexpected command"
      />
    </MemoryRouter>,
  );
  await user.click(screen.getByRole('button', { name: 'Unexpected command' }));
  expect(await screen.findByText(/Needs a code fix/)).toBeTruthy();
  expect(
    screen.getByRole('link', { name: 'Go to command #4' }).getAttribute('href'),
  ).toBe('/invocations/inv_child#command-4');
});

it('keeps the active journal view when jumping within the same invocation', async () => {
  const user = userEvent.setup();
  render(
    <MemoryRouter initialEntries={['/invocations/inv_parent?detail=all']}>
      <Failure
        isRetrying
        invocationId="inv_parent"
        commandIndex={4}
        message="Connection refused"
      />
    </MemoryRouter>,
  );
  await user.click(screen.getByRole('button', { name: 'Connection refused' }));
  const link = await screen.findByRole('link', { name: 'Go to command #4' });
  expect(link.getAttribute('href')).toBe(
    '/invocations/inv_parent?detail=all#command-4',
  );
  expect(screen.queryByText(/code fix/)).toBeNull();
});
