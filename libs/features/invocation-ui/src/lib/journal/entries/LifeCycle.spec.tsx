import { render, screen } from '@testing-library/react';
import { LifeCycle } from './LifeCycle';

vi.mock('../Entry', () => ({ ENTRY_COMMANDS_COMPONENTS: {} }));

type Props = Parameters<typeof LifeCycle>[0];

const retrying = {
  type: 'Retrying',
  category: 'event',
  start: '2026-12-02T10:00:00.000Z',
  isPending: false,
} as Props['entry'];

function invocation(fields: Record<string, unknown> = {}) {
  return {
    id: 'inv_child',
    status: 'backing-off',
    ...fields,
  } as Props['invocation'];
}

describe('LifeCycle', () => {
  it('shows the last failure on the Next retry row', () => {
    render(
      <LifeCycle
        entry={retrying}
        invocation={invocation({
          last_failure: 'Connection refused',
          last_failure_error_code: 'RT0010',
        })}
      />,
    );

    expect(screen.getByText('after')).toBeTruthy();
    expect(
      screen.getByRole('button', { name: /Connection refused/ }),
    ).toBeTruthy();
  });

  it('keeps the Next retry row plain when no failure was recorded', () => {
    render(<LifeCycle entry={retrying} invocation={invocation()} />);

    expect(screen.getByText('Next retry')).toBeTruthy();
    expect(screen.queryByText('after')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });
});
