import { render } from '@testing-library/react';
import { SnapshotTimeProvider } from '@restate/util-snapshot-time';
import { TableDate } from './TableDate';

describe('TableDate', () => {
  it('keeps the original timestamp and the direction relative to the snapshot', () => {
    const date = '2026-10-12T08:00:00Z';
    const { container } = render(
      <SnapshotTimeProvider lastSnapshot={Date.parse('2026-10-12T07:59:55Z')}>
        <TableDate value={date} tooltipTitle="Registered at" />
        <TableDate
          value="2026-10-12T07:59:50Z"
          tooltipTitle="Last activity"
          inline
        />
        <TableDate tooltipTitle="Created at" />
      </SnapshotTimeProvider>,
    );
    const times = container.querySelectorAll('time');
    expect(times).toHaveLength(2);
    expect(times[0]?.getAttribute('datetime')).toBe(date);
    expect(times[0]?.textContent).toBe('in 5s');
    expect(times[1]?.textContent).toBe('5s ago');
  });
});
