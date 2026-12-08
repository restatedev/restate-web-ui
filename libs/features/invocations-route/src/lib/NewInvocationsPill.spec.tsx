import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { NewInvocationsPill } from './NewInvocationsPill';
import { NO_NEW_INVOCATIONS } from './newInvocationCounts';

function renderPill(total: number | undefined, byStatus: [string, number][]) {
  const onClick = vi.fn();
  render(
    <NewInvocationsPill
      counts={{ total, byStatus: new Map(byStatus) }}
      onClick={onClick}
    />,
  );
  return onClick;
}

describe('NewInvocationsPill', () => {
  it('shows nothing without news', () => {
    render(
      <NewInvocationsPill counts={NO_NEW_INVOCATIONS} onClick={vi.fn()} />,
    );
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('shows new invocations with the problem statuses that grew and refreshes on click', () => {
    const onClick = renderPill(3, [
      ['succeeded', 2],
      ['paused', 1],
      ['failed', 1],
    ]);
    const button = screen.getByRole('button', {
      name: '3 new invocations, 1 failed, 1 paused. Refresh to show them',
    });
    expect(button.textContent).toBe('3 new invocationsFailed1Paused1');
    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('shows problem statuses alone when the total is unknown', () => {
    renderPill(undefined, [
      ['backing-off', 2],
      ['failed', 1],
    ]);
    expect(screen.getByRole('button').textContent).toBe(
      'Since this list loadedFailed1Backing off2',
    );
  });

  it('stays hidden when only other statuses grew', () => {
    renderPill(undefined, [['succeeded', 4]]);
    expect(screen.queryByRole('button')).toBeNull();
  });
});
