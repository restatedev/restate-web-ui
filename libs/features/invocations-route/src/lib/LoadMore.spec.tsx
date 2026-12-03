import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { LoadMore } from './LoadMore';

describe('LoadMore', () => {
  it('loads the next page and ignores presses while it loads', async () => {
    const onLoadMore = vi.fn();
    const { rerender } = render(
      <LoadMore
        state={{ isAvailable: true, isLoading: false }}
        onLoadMore={onLoadMore}
      />,
    );

    await userEvent.click(
      screen.getByRole('button', { name: 'Load more invocations' }),
    );
    expect(onLoadMore).toHaveBeenCalledTimes(1);

    rerender(
      <LoadMore
        state={{ isAvailable: true, isLoading: true }}
        onLoadMore={onLoadMore}
      />,
    );
    const loading = screen.getByRole<HTMLButtonElement>('button', {
      name: 'Loading more…',
    });
    expect(loading.disabled).toBe(false);
    await userEvent.click(loading);
    expect(onLoadMore).toHaveBeenCalledTimes(1);

    rerender(
      <LoadMore
        state={{
          isAvailable: true,
          isLoading: false,
          error: new Error('Query timed out'),
        }}
        onLoadMore={onLoadMore}
      />,
    );
    expect(
      screen.getByText('Couldn’t load more: Query timed out'),
    ).toBeTruthy();
  });

  it('explains why the next page is unavailable', () => {
    render(
      <LoadMore
        state={{ isAvailable: false, reason: 'Sort the list to load more' }}
        onLoadMore={vi.fn()}
      />,
    );

    expect(
      screen.getByRole<HTMLButtonElement>('button', {
        name: 'Load more invocations',
      }).disabled,
    ).toBe(true);
    expect(screen.getByText('Sort the list to load more')).toBeTruthy();
  });
});
