import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  Column,
  Row,
  Table,
  TableBody,
  TableHeader,
} from 'react-aria-components';
import {
  BatchBannerCell,
  type BatchBannerRow,
  isBatchBannerRow,
  LoadMoreButton,
  type LoadMoreState,
  withBatchBanners,
} from './BatchBanner';

const page = (ids: string[], fetchedAt?: number) => ({
  rows: ids.map((id) => ({ id })),
  limit: 2,
  fetchedAt,
});
const available: LoadMoreState = {
  isAvailable: true,
  isLoading: false,
  isBusy: false,
  isPaused: false,
};

function banners(items: ({ id: string } | BatchBannerRow)[]) {
  return items.map((item) =>
    isBatchBannerRow(item)
      ? { id: item.id, ...item.batchBanner }
      : { id: item.id },
  );
}

function lastBanner(pages: ReturnType<typeof page>[], state: LoadMoreState) {
  const item = withBatchBanners(pages, state).at(-1);
  if (!item || !isBatchBannerRow(item)) throw new Error('No banner');
  return item;
}

function renderBanner(row: BatchBannerRow, onLoadMore = vi.fn()) {
  const view = (banner: BatchBannerRow) => (
    <Table aria-label="Invocations">
      <TableHeader>
        <Column isRowHeader>Id</Column>
      </TableHeader>
      <TableBody>
        <Row id={banner.id}>
          <BatchBannerCell
            banner={banner.batchBanner}
            hasContent
            onLoadMore={onLoadMore}
          />
        </Row>
      </TableBody>
    </Table>
  );
  const result = render(view(row));
  return {
    ...result,
    onLoadMore,
    rerender: (banner: BatchBannerRow) => result.rerender(view(banner)),
  };
}

let observers: {
  callback: IntersectionObserverCallback;
  disconnect: ReturnType<typeof vi.fn>;
}[] = [];

beforeEach(() => {
  observers = [];
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      disconnect = vi.fn();
      constructor(callback: IntersectionObserverCallback) {
        observers.push({ callback, disconnect: this.disconnect });
      }
      observe() {
        return undefined;
      }
    },
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function intersect(isIntersecting: boolean) {
  const observer = observers.at(-1);
  act(() =>
    observer?.callback(
      [{ isIntersecting } as IntersectionObserverEntry],
      {} as IntersectionObserver,
    ),
  );
}

describe('withBatchBanners', () => {
  it('handles a batch larger than the engine argument limit', () => {
    const rows = Array.from({ length: 200_000 }, (_, i) => ({ id: String(i) }));
    const items = withBatchBanners([{ rows, limit: rows.length }], available);
    expect(items).toHaveLength(rows.length + 1);
    expect(items[0]).toBe(rows[0]);
    expect(items.at(-2)).toBe(rows.at(-1));
    expect(items.at(-1)).toMatchObject({
      batchBanner: { kind: 'next', first: 200_001, last: 400_000 },
    });
  });

  it('counts unique rows within every batch and skips duplicate-only batches', () => {
    const items = withBatchBanners(
      [page(['a', 'a']), page(['a', 'a']), page(['b', 'b'], 1000)],
      undefined,
    );
    expect(banners(items)).toEqual([
      { id: 'a' },
      { id: '__batch_2__', kind: 'loaded', first: 2, last: 2, loadedAt: 1000 },
      { id: 'b' },
      { id: '__batch_end__', kind: 'end', shown: 2 },
    ]);
  });

  it('starts each later batch with a banner and ends with the next one', () => {
    const items = withBatchBanners(
      [page(['a', 'b']), page(['b', 'c'], 1000), page(['d', 'e'], 2000)],
      available,
    );

    expect(banners(items)).toEqual([
      { id: 'a' },
      { id: 'b' },
      { id: '__batch_1__', kind: 'loaded', first: 3, last: 3, loadedAt: 1000 },
      { id: 'c' },
      { id: '__batch_2__', kind: 'loaded', first: 4, last: 5, loadedAt: 2000 },
      { id: 'd' },
      { id: 'e' },
      {
        id: '__batch_3__',
        kind: 'next',
        first: 6,
        last: 7,
        isLoading: false,
        isPaused: false,
        canLoad: true,
        error: undefined,
      },
    ]);
  });

  it('waits while any page loads, after an error and after a short batch', () => {
    const busy = lastBanner([page(['a', 'b'])], { ...available, isBusy: true });
    const failed = lastBanner([page(['a', 'b'])], {
      ...available,
      error: new Error('Query timed out'),
    });
    const paused = lastBanner([page(['a'])], { ...available, isPaused: true });

    expect(busy.batchBanner).toMatchObject({ isLoading: true, canLoad: false });
    expect(failed.batchBanner).toMatchObject({
      isLoading: false,
      canLoad: false,
    });
    expect(paused.batchBanner).toMatchObject({
      isLoading: false,
      isPaused: true,
      canLoad: false,
    });
  });

  it('says why the list stops, or that it ended', () => {
    expect(
      banners(
        withBatchBanners([page(['a', 'b'])], {
          isAvailable: false,
          reason: 'Sort the list to load more',
        }),
      ).at(-1),
    ).toEqual({
      id: '__batch_unavailable__',
      kind: 'unavailable',
      shown: 2,
      reason: 'Sort the list to load more',
    });
    expect(
      banners(withBatchBanners([page(['a', 'b']), page(['c'])], undefined)).at(
        -1,
      ),
    ).toEqual({ id: '__batch_end__', kind: 'end', shown: 3 });
    expect(banners(withBatchBanners([page(['a'])], undefined))).toEqual([
      { id: 'a' },
    ]);
    expect(withBatchBanners([page([]), page([])], undefined)).toEqual([]);
    expect(
      withBatchBanners([page([])], { ...available, isPaused: true }),
    ).toEqual([]);
  });
});

describe('BatchBannerCell', () => {
  it('loads the next batch only once the banner is on screen', () => {
    const { onLoadMore, rerender } = renderBanner(
      lastBanner([page(['a', 'b'])], available),
    );
    expect(screen.getByText('Rows 3–4')).toBeTruthy();

    intersect(false);
    expect(onLoadMore).not.toHaveBeenCalled();
    intersect(true);
    expect(onLoadMore).toHaveBeenCalledTimes(1);

    const observer = observers.at(-1);
    rerender(
      lastBanner([page(['a', 'b'])], {
        ...available,
        isLoading: true,
        isBusy: true,
      }),
    );
    expect(observer?.disconnect).toHaveBeenCalled();
    expect(screen.getByText('Loading rows 3–4…')).toBeTruthy();

    rerender(
      lastBanner([page(['a', 'b'])], {
        ...available,
        error: new Error('Query timed out'),
      }),
    );
    expect(
      screen.getByText('Couldn’t load rows 3–4: Query timed out'),
    ).toBeTruthy();
  });

  it('leaves the next batch to the button after a short batch', () => {
    const { onLoadMore } = renderBanner(
      lastBanner([page(['a'])], { ...available, isPaused: true }),
    );

    expect(screen.getByText('load with the button below')).toBeTruthy();
    expect(observers).toHaveLength(0);
    expect(onLoadMore).not.toHaveBeenCalled();
  });

  it('shows when a batch was loaded', () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    vi.setSystemTime(10_000);
    const [, , banner] = withBatchBanners(
      [page(['a', 'b']), page(['c'], 5_000)],
      undefined,
    );
    if (!banner || !isBatchBannerRow(banner)) throw new Error('No banner');
    renderBanner(banner);

    expect(screen.getByText('Rows 3–3')).toBeTruthy();
    expect(screen.getByText('just now')).toBeTruthy();
    act(() => vi.advanceTimersByTime(5_000));
    expect(screen.getByText('10s ago')).toBeTruthy();
  });
});

describe('LoadMoreButton', () => {
  it('loads more after a short batch and tries again after an error', async () => {
    const onLoadMore = vi.fn();
    const { rerender } = render(
      <LoadMoreButton state={available} onLoadMore={onLoadMore} />,
    );
    expect(screen.queryByRole('button')).toBeNull();

    rerender(
      <LoadMoreButton
        state={{ ...available, isPaused: true, isBusy: true }}
        onLoadMore={onLoadMore}
      />,
    );
    expect(screen.queryByRole('button')).toBeNull();

    rerender(
      <LoadMoreButton
        state={{ ...available, isPaused: true }}
        onLoadMore={onLoadMore}
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Load more' }));

    rerender(
      <LoadMoreButton
        state={{ ...available, error: new Error('Query timed out') }}
        onLoadMore={onLoadMore}
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onLoadMore).toHaveBeenCalledTimes(2);
  });
});
