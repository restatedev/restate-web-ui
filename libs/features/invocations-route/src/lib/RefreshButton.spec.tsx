import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { RefreshButton } from './RefreshButton';

describe('RefreshButton', () => {
  it('names the new invocations and still refreshes on click', () => {
    const onClick = vi.fn();
    render(
      <RefreshButton
        isFetching={false}
        label="Refresh invocations"
        newCount={3}
        onClick={onClick}
      />,
    );
    fireEvent.click(
      screen.getByRole('button', {
        name: '3 new invocations since this list loaded. Refresh to show them',
      }),
    );
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('keeps its plain label without new invocations or while loading', () => {
    const { rerender } = render(
      <RefreshButton
        isFetching={false}
        label="Refresh invocations"
        onClick={vi.fn()}
      />,
    );
    expect(
      screen.getByRole('button', { name: 'Refresh invocations' }),
    ).toBeTruthy();
    rerender(
      <RefreshButton
        isFetching
        label="Refresh invocations"
        newCount={3}
        onClick={vi.fn()}
      />,
    );
    expect(
      screen.getByRole('button', { name: 'Refresh invocations' }),
    ).toBeTruthy();
  });
});
