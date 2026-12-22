import { act, fireEvent, render, screen } from '@testing-library/react';
import { createRecordStore, RecordLayer } from './RecordPanel';
import type { RunOutcome } from './run';

vi.mock('@restate/features-invocation-route', () => ({
  InvocationId: ({ id }: { id: string }) => (
    <a href={`/invocations/${id}`}>{id}</a>
  ),
}));

const outcome = {
  rows: [{ name: 'first' }, { name: 'second' }],
  columns: ['name'],
} as unknown as RunOutcome;

describe('RecordLayer', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    window.scrollBy = vi.fn();
    window.localStorage.clear();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('puts the close button first and reports the row it closed', () => {
    const store = createRecordStore();
    const onClosed = vi.fn();
    render(<RecordLayer store={store} shown={outcome} onClosed={onClosed} />);
    act(() => store.open(outcome, 1));

    expect(screen.getByRole('region', { name: 'Row 2 of 2' })).toBeTruthy();
    expect(screen.getAllByRole('button')[0]?.getAttribute('aria-label')).toBe(
      'Close row',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Close row' }));
    expect(store.isOpen(outcome, 1)).toBe(false);
    act(() => vi.runAllTimers());
    expect(screen.queryByRole('region')).toBeNull();
    expect(onClosed).toHaveBeenCalledWith(1);
  });

  it('resizes from the keyboard and keeps the height for the next row', () => {
    const store = createRecordStore();
    const { unmount } = render(<RecordLayer store={store} shown={outcome} />);
    act(() => store.open(outcome, 0));
    const getHeight = () =>
      screen.getByRole('region').style.getPropertyValue('--record-height');
    const separator = screen.getByRole('separator', { name: 'Resize the row' });
    const initial = getHeight();

    fireEvent.keyDown(separator, { key: 'Home' });
    expect(getHeight()).toBe('160px');
    expect(store.isOpen(outcome, 0)).toBe(true);

    unmount();
    render(<RecordLayer store={store} shown={outcome} />);
    expect(getHeight()).toBe('160px');

    fireEvent.doubleClick(
      screen.getByRole('separator', { name: 'Resize the row' }),
    );
    expect(getHeight()).toBe(initial);
  });

  describe('when the window is resized', () => {
    const initialHeight = window.innerHeight;
    const row = document.createElement('div');
    row.dataset['consoleRow'] = '0';
    const placeRow = (top: number) => {
      row.getBoundingClientRect = () => new DOMRect(0, top, 100, 40);
    };
    const scrollTo = (scrollY: number) => {
      vi.stubGlobal('scrollY', scrollY);
      fireEvent.scroll(window);
    };
    const resizeWindow = (height: number) => {
      window.innerHeight = height;
      fireEvent(window, new Event('resize'));
    };
    const openRow = (top: number) => {
      placeRow(top);
      const store = createRecordStore();
      render(<RecordLayer store={store} shown={outcome} />);
      act(() => store.open(outcome, 0));
    };
    beforeEach(() => {
      window.innerHeight = 900;
      document.body.append(row);
    });
    afterEach(() => {
      row.remove();
      window.innerHeight = initialHeight;
      vi.unstubAllGlobals();
    });

    it('keeps a visible row above the preview', () => {
      openRow(400);
      resizeWindow(400);
      expect(window.scrollBy).toHaveBeenCalledExactlyOnceWith({
        top: 48,
        behavior: 'instant',
      });
    });

    it('leaves the page alone when the row is scrolled off screen', () => {
      openRow(400);
      placeRow(-500);
      scrollTo(900);
      resizeWindow(300);
      placeRow(700);
      scrollTo(0);
      resizeWindow(350);
      expect(window.scrollBy).not.toHaveBeenCalled();
    });

    it.each([
      ['before', true],
      ['after', false],
    ])(
      'keeps a visible row when the page end moves it %s the resize event',
      (_, isScrollFirst) => {
        openRow(400);
        scrollTo(2000);
        resizeWindow(500);
        expect(window.scrollBy).not.toHaveBeenCalled();
        placeRow(700);
        window.innerHeight = 600;
        vi.stubGlobal('scrollY', 1700);
        if (isScrollFirst) fireEvent.scroll(window);
        resizeWindow(600);
        expect(window.scrollBy).toHaveBeenCalledExactlyOnceWith({
          top: 148,
          behavior: 'instant',
        });
      },
    );
  });

  it('links invocation ids, but not canonical ids', () => {
    const id = 'inv_18cx8m8ncFOM6d69099obI7DZNDIG1ex2x';
    const canonicalId = `${id}_1131574`;
    const ids = {
      rows: [{ id, canonical_id: canonicalId }],
      columns: ['id', 'canonical_id'],
    } as unknown as RunOutcome;
    const store = createRecordStore();
    render(<RecordLayer store={store} shown={ids} />);
    act(() => store.open(ids, 0));

    expect(screen.getByRole('link', { name: id })).toBeTruthy();
    expect(screen.getByText(canonicalId).closest('a')).toBeNull();
  });

  it('knows which row is open while moving and closing', () => {
    const store = createRecordStore();
    expect(store.isOpen(outcome, 0)).toBe(false);
    store.open(outcome, 0);
    expect(store.isOpen(outcome, 0)).toBe(true);
    store.move(1);
    expect(store.isOpen(outcome, 0)).toBe(false);
    expect(store.isOpen(outcome, 1)).toBe(true);
    store.close();
    expect(store.isOpen(outcome, 1)).toBe(false);
    store.open(outcome, 1);
    expect(store.isOpen(outcome, 1)).toBe(true);
    expect(store.isOpen({ ...outcome }, 1)).toBe(false);
  });
});
