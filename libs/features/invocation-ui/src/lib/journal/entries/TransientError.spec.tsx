import { fireEvent, render, screen } from '@testing-library/react';
import { NoCommandTransientError } from './TransientError';

vi.mock('../../FailureLink', () => ({ FailureLink: () => null }));

type Props = Parameters<typeof NoCommandTransientError>[0];

const entry = {
  type: 'Event: TransientError',
  category: 'event',
  index: 1,
  message: 'boom',
  relatedRestateErrorCode: 'RT0007',
} as Props['entry'];

it.each([
  ['backing-off', /^Handler error/],
  ['succeeded', /^Transient failure/],
])('titles a handler error of a %s invocation', async (status, title) => {
  render(
    <NoCommandTransientError
      entry={entry}
      invocation={{ id: 'inv_1', status } as Props['invocation']}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: /boom/ }));
  expect(await screen.findByText(title)).toBeTruthy();
  expect(Boolean(screen.queryByText(/deploy a fix/))).toBe(
    status === 'backing-off',
  );
});
