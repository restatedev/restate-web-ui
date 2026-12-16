import { render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { Attempt } from './Attempt';

type Props = ComponentProps<typeof Attempt>;

it.each([
  ['succeeded', 'success', 'Succeeded'],
  ['failed', 'failure', 'Failed'],
  ['cancelled', 'failure', 'Cancelled'],
])(
  'says how the last attempt of a %s invocation ended',
  (status, completion_result, label) => {
    render(
      <Attempt
        entry={
          {
            category: 'event',
            type: 'Attempt',
            index: 1,
            attempt: 2,
            outcome: 'returned',
            attemptKey: 'attempt-2',
          } as Props['entry']
        }
        invocation={
          { id: 'inv_test', status, completion_result } as Props['invocation']
        }
      />,
    );

    expect(screen.getByText('Attempt 2')).toBeTruthy();
    expect(screen.getByText(label)).toBeTruthy();
  },
);
