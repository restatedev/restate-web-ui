import { act, render } from '@testing-library/react';
import { SnapshotTimeProvider } from '@restate/util-snapshot-time';
import { TableDate } from './TableDate';

const MINUTE = 60_000;

afterEach(() => {
  vi.useRealTimers();
});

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

  it('advances from now when live, also for a date after the page loaded', () => {
    const loadedAt = Date.now();
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    vi.setSystemTime(loadedAt + 10 * MINUTE);
    const { container } = render(
      <>
        <TableDate
          value={new Date(loadedAt - MINUTE).toISOString()}
          tooltipTitle="Deployed at"
          live
        />
        <TableDate
          value={new Date(loadedAt + 10 * MINUTE).toISOString()}
          tooltipTitle="Deployed at"
          live
        />
      </>,
    );
    const ages = () =>
      Array.from(
        container.querySelectorAll('time'),
        (time) => time.textContent,
      );

    expect(ages()).toEqual(['11m ago', 'just now']);
    act(() => vi.advanceTimersByTime(10_000));
    expect(ages()).toEqual(['11m ago', '10s ago']);
    for (let step = 0; step < 5; step++) {
      act(() => vi.advanceTimersByTime(10_000));
    }
    expect(ages()).toEqual(['12m ago', '1m ago']);
    act(() => vi.advanceTimersByTime(MINUTE));
    expect(ages()).toEqual(['13m ago', '2m ago']);
  });

  it('says "just now" until the browser clock passes the date, then advances', () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    const { container } = render(
      <TableDate
        value={new Date(Date.now() + 30_000).toISOString()}
        tooltipTitle="Deployed at"
        live
      />,
    );
    for (let step = 0; step < 3; step++) {
      expect(container.textContent).toBe('just now');
      act(() => vi.advanceTimersByTime(10_000));
    }
    expect(container.textContent).toBe('just now');
    act(() => vi.advanceTimersByTime(10_000));
    expect(container.textContent).toBe('10s ago');
  });
});
