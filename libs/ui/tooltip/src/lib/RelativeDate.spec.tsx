import { SnapshotTimeProvider } from '@restate/util-snapshot-time';
import { act, render, screen } from '@testing-library/react';
import { RelativeDate } from './RelativeDate';

const at = (ms: number) => new Date(ms).toISOString();

afterEach(() => {
  vi.useRealTimers();
});

describe('RelativeDate', () => {
  it('counts from the snapshot and stays put', () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    vi.setSystemTime(10 * 60_000);
    render(
      <SnapshotTimeProvider lastSnapshot={2 * 60 * 60_000}>
        <RelativeDate date={at(0)} title="Created at" />
      </SnapshotTimeProvider>,
    );

    expect(screen.getByText('2h ago')).toBeTruthy();
    act(() => vi.advanceTimersByTime(60 * 60_000));
    expect(screen.getByText('2h ago')).toBeTruthy();
  });

  it('counts from now when live, in steps of 10 seconds, then minutes', () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    vi.setSystemTime(105_000);
    render(<RelativeDate date={at(100_000)} title="Loaded at" live />);

    expect(screen.getByText('just now')).toBeTruthy();
    act(() => vi.advanceTimersByTime(4_999));
    expect(screen.getByText('just now')).toBeTruthy();
    act(() => vi.advanceTimersByTime(1));
    expect(screen.getByText('10s ago')).toBeTruthy();
    act(() => vi.advanceTimersByTime(9_999));
    expect(screen.getByText('10s ago')).toBeTruthy();
    act(() => vi.advanceTimersByTime(1));
    expect(screen.getByText('20s ago')).toBeTruthy();
    for (let step = 0; step < 4; step++) {
      act(() => vi.advanceTimersByTime(10_000));
    }
    expect(screen.getByText('1m ago')).toBeTruthy();
    act(() => vi.advanceTimersByTime(59_999));
    expect(screen.getByText('1m ago')).toBeTruthy();
    act(() => vi.advanceTimersByTime(1));
    expect(screen.getByText('2m ago')).toBeTruthy();
  });
});
