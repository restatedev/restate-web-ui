import { render } from '@testing-library/react';
import { SnapshotTimeProvider } from '@restate/util-snapshot-time';
import { InvocationTableDate } from './InvocationTableCell';
import { InvocationDuration } from './InvocationDuration';

describe('InvocationTableDate', () => {
  it('switches dates and ongoing durations at the same cell width', () => {
    const created = '2026-08-17T12:00:00Z';
    const { container } = render(
      <SnapshotTimeProvider lastSnapshot={Date.parse('2026-08-17T12:01:24Z')}>
        <InvocationTableDate value={created} />
        <InvocationDuration
          invocation={{ created_at: created, duration: 'PT1M24S' }}
        />
      </SnapshotTimeProvider>,
    );
    const cells = container.querySelectorAll('[class*="@container/time"]');
    expect(cells).toHaveLength(2);
    for (const cell of cells) {
      expect(cell.querySelector('[class*="/time:hidden"]')?.textContent).toBe(
        '1m',
      );
      expect(
        cell.querySelector('[class*="/time:inline"]')?.textContent,
      ).toContain('24s');
    }
  });

  it('qualifies a past date when a past prefix is provided', () => {
    const { container } = render(
      <SnapshotTimeProvider lastSnapshot={Date.parse('2026-08-17T12:00:02Z')}>
        <InvocationTableDate
          value="2026-08-17T12:00:00Z"
          tooltipTitle="Next transition"
          pastPrefix="Scheduled for "
        />
      </SnapshotTimeProvider>,
    );

    expect(container.textContent).toBe('Scheduled for 2s ago');
    const suffix = container.querySelector('.text-2xs');
    expect(suffix?.textContent).toBe(' ago');
    expect(suffix?.className).toContain('text-subtle');
  });
});
