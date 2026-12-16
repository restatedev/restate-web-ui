import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { JournalFollow } from './JournalFollow';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function follow(entriesBottom: number) {
  const panel = document.createElement('div');
  const list = document.createElement('div');
  panel.append(list);
  const position = (element: HTMLElement, bottom: number) => {
    element.getBoundingClientRect = () => new DOMRect(0, 0, 500, bottom);
  };
  position(panel, window.innerHeight + 450);
  position(list, entriesBottom);
  const onFollowingChange = vi.fn();
  const view = (entryCount: number) => (
    <JournalFollow
      journalRef={{ current: panel }}
      entriesRef={{ current: list }}
      onFollowingChange={onFollowingChange}
      isEnabled
      isComplete={false}
      contentSize={entryCount * 36}
      entryCount={entryCount}
    />
  );
  const { rerender } = render(view(3));
  return {
    onFollowingChange,
    append: () => {
      position(list, entriesBottom + 36);
      rerender(view(4));
    },
  };
}

it('ignores panel whitespace and updates when the last visible row moves past the fold', () => {
  follow(window.innerHeight - 12);
  expect(screen.queryByRole('button')).toBeNull();
  vi.stubGlobal('innerHeight', window.innerHeight - 80);
  fireEvent.resize(window);
  expect(screen.getByRole('button', { name: 'Latest entries' })).toBeTruthy();
  vi.stubGlobal('innerHeight', window.innerHeight + 80);
  fireEvent.resize(window);
  expect(screen.queryByRole('button')).toBeNull();
});

it('scrolls to the new row rather than the bottom of the panel', () => {
  const scrollTo = vi.fn();
  vi.stubGlobal('scrollTo', scrollTo);
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  const { append, onFollowingChange } = follow(window.innerHeight);
  append();
  fireEvent.click(screen.getByRole('button', { name: '1 new entry' }));
  expect(scrollTo).toHaveBeenCalledWith({ top: 36, behavior: 'instant' });
  expect(onFollowingChange).toHaveBeenCalledWith(true);
  expect(screen.queryByRole('button')).toBeNull();
});
