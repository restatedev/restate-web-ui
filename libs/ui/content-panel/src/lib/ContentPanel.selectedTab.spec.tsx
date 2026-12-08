import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { vi } from 'vitest';
import { ContentPanel } from './ContentPanel';

const layout = { stripWidth: 300, tabWidth: 100, scrollLeft: 0 };
const pendingObservers = new Set<ResizeObserverMock>();
const activeObservers = new Set<ResizeObserverMock>();

class ResizeObserverMock implements ResizeObserver {
  callback: ResizeObserverCallback;
  targets = new Set<Element>();
  constructor(callback: ResizeObserverCallback) {
    this.callback = callback;
  }
  observe(target: Element) {
    if (this.targets.has(target)) return;
    this.targets.add(target);
    activeObservers.add(this);
    pendingObservers.add(this);
  }
  unobserve = vi.fn();
  disconnect() {
    this.targets.clear();
    activeObservers.delete(this);
    pendingObservers.delete(this);
  }
}

function renderedTabs() {
  return Array.from(document.querySelectorAll('[role="tablist"] [role="tab"]'));
}

function strip() {
  const element = screen.getByRole('tablist', { name: 'Tabs' }).parentElement;
  if (!element) throw new Error('Tabs were not rendered');
  return element;
}

function maxScrollLeft() {
  return Math.max(
    0,
    renderedTabs().length * layout.tabWidth - layout.stripWidth,
  );
}

function currentScrollLeft() {
  return Math.min(layout.scrollLeft, maxScrollLeft());
}

const scrollBy = vi.fn(({ left = 0 }: ScrollToOptions) => {
  layout.scrollLeft = Math.min(
    maxScrollLeft(),
    Math.max(0, currentScrollLeft() + left),
  );
});

function layoutRect(element: Element) {
  if (element.matches('[role="tab"]')) {
    const left =
      renderedTabs().indexOf(element) * layout.tabWidth - currentScrollLeft();
    return new DOMRect(left, 0, layout.tabWidth, 32);
  }
  if (element.querySelector(':scope > [role="tablist"]')) {
    return new DOMRect(0, 0, layout.stripWidth, 40);
  }
  return new DOMRect();
}

function nextFrame() {
  act(() => {
    vi.advanceTimersToNextFrame();
    for (let depth = 0; pendingObservers.size > 0 && depth < 10; depth++) {
      for (const observer of Array.from(pendingObservers)) {
        pendingObservers.delete(observer);
        observer.callback([], observer);
      }
    }
  });
}

function resize(elements: Element[]) {
  activeObservers.forEach((observer) => {
    if (elements.some((element) => observer.targets.has(element))) {
      pendingObservers.add(observer);
    }
  });
  nextFrame();
}

function resizeStrip(width: number) {
  layout.stripWidth = width;
  resize([strip()]);
}

function widenTabs(width: number) {
  layout.tabWidth = width;
  resize(renderedTabs());
}

function panel(ids: string[], selectedId: string, maxVisible?: number) {
  return (
    <MemoryRouter>
      <ContentPanel
        tabs={{
          items: ids.map((id) => ({ id, label: id })),
          selectedId,
          maxVisible,
          onSelect: vi.fn(),
        }}
      >
        <div />
      </ContentPanel>
    </MemoryRouter>
  );
}

function selectedTabBounds() {
  const { left, right } = screen
    .getByRole('tab', { selected: true })
    .getBoundingClientRect();
  return { left, right };
}

describe('ContentPanel selected tab', () => {
  beforeAll(() => {
    vi.useFakeTimers({
      toFake: ['requestAnimationFrame', 'cancelAnimationFrame'],
    });
    globalThis.ResizeObserver = ResizeObserverMock;
    Object.defineProperty(HTMLElement.prototype, 'scrollBy', {
      configurable: true,
      value: scrollBy,
    });
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
      function (this: Element) {
        return layoutRect(this);
      },
    );
  });

  afterAll(() => {
    vi.useRealTimers();
  });

  beforeEach(() => {
    layout.stripWidth = 300;
    layout.tabWidth = 100;
    layout.scrollLeft = 0;
    scrollBy.mockClear();
  });

  it('scrolls to the selected tab once it renders after the selection', () => {
    const { rerender } = render(panel(['all'], 'e'));
    nextFrame();
    expect(scrollBy).not.toHaveBeenCalled();

    rerender(panel(['all', 'b', 'c', 'd', 'e'], 'e'));
    nextFrame();

    expect(scrollBy).toHaveBeenCalledWith(
      expect.objectContaining({ behavior: 'auto' }),
    );
    expect(selectedTabBounds()).toEqual({ left: 200, right: 300 });
  });

  it('keeps the selected tab in view when the tabs reorder or the strip narrows', () => {
    const { rerender } = render(panel(['all', 'c', 'b', 'd', 'e'], 'c'));
    nextFrame();
    expect(scrollBy).not.toHaveBeenCalled();

    rerender(panel(['all', 'b', 'd', 'e', 'c'], 'c'));
    nextFrame();
    expect(selectedTabBounds()).toEqual({ left: 200, right: 300 });

    resizeStrip(200);
    expect(selectedTabBounds()).toEqual({ left: 100, right: 200 });
    expect(scrollBy).not.toHaveBeenCalledWith(
      expect.objectContaining({ behavior: 'smooth' }),
    );
  });

  it('keeps the selected tab in view when the tabs get wider', () => {
    render(panel(['a', 'b', 'c', 'd', 'e'], 'e'));
    nextFrame();
    expect(selectedTabBounds()).toEqual({ left: 200, right: 300 });

    widenTabs(120);

    expect(selectedTabBounds()).toEqual({ left: 180, right: 300 });
  });

  it('watches tabs that render after the visible tabs change', () => {
    const { rerender } = render(panel(['x'], 'e'));
    nextFrame();

    rerender(panel(['a', 'b', 'c', 'd', 'e'], 'e'));
    nextFrame();
    expect(selectedTabBounds()).toEqual({ left: 200, right: 300 });

    widenTabs(120);

    expect(selectedTabBounds()).toEqual({ left: 180, right: 300 });
  });

  it('leaves the strip where the user scrolled it until another tab is selected', () => {
    const ids = ['a', 'b', 'c', 'd', 'e'];
    const { rerender } = render(panel(ids, 'e'));
    nextFrame();
    scrollBy.mockClear();

    fireEvent.wheel(strip());
    resizeStrip(200);
    widenTabs(120);
    expect(scrollBy).not.toHaveBeenCalled();

    rerender(panel(ids, 'b'));
    nextFrame();
    expect(scrollBy).toHaveBeenCalledWith(
      expect.objectContaining({ behavior: 'smooth' }),
    );
  });

  it('scrolls smoothly to a tab selected from outside the strip', () => {
    const ids = ['a', 'b', 'c', 'd', 'e', 'f'];
    const { rerender } = render(panel(ids, 'e'));
    nextFrame();
    expect(scrollBy).toHaveBeenLastCalledWith(
      expect.objectContaining({ behavior: 'auto' }),
    );

    rerender(panel(ids, 'b'));
    nextFrame();

    expect(scrollBy).toHaveBeenLastCalledWith(
      expect.objectContaining({ behavior: 'smooth' }),
    );
    expect(selectedTabBounds()).toEqual({ left: 48, right: 148 });
  });

  it('scrolls to a tab promoted from the More menu', () => {
    const ids = ['all', 'b', 'c', 'd', 'e', 'f'];
    const { rerender } = render(panel(ids, 'all', 3));
    nextFrame();

    rerender(panel(ids, 'f', 3));
    nextFrame();

    expect(scrollBy).toHaveBeenLastCalledWith(
      expect.objectContaining({ behavior: 'smooth' }),
    );
    expect(selectedTabBounds()).toEqual({ left: 200, right: 300 });
  });

  it('centers a tab that is too wide for the chevron margins', () => {
    layout.stripWidth = 150;
    render(panel(['a', 'b', 'c', 'd', 'e'], 'c'));
    nextFrame();

    expect(selectedTabBounds()).toEqual({ left: 25, right: 125 });
  });
});
