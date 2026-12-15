import { act, fireEvent, render, screen } from '@testing-library/react';
import { Button } from 'react-aria-components';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Popover } from './Popover';
import { PopoverContent } from './PopoverContent';
import { PopoverHoverTrigger } from './PopoverTrigger';

function HoverPopover() {
  return (
    <Popover>
      <PopoverHoverTrigger openDelay={300}>
        <Button>chip</Button>
      </PopoverHoverTrigger>
      <PopoverContent isNonModal>payload</PopoverContent>
    </Popover>
  );
}

describe('PopoverHoverTrigger', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('opens once the pointer moves over the trigger', () => {
    render(<HoverPopover />);
    const trigger = screen.getByRole('button', { name: 'chip' });

    fireEvent.mouseEnter(trigger);
    fireEvent.mouseMove(trigger);
    act(() => {
      vi.advanceTimersByTime(350);
    });

    expect(screen.getByText('payload')).toBeTruthy();
  });

  it('uses the element under the pointer to hand off without measuring unrelated triggers', () => {
    render(
      <>
        <HoverPopover />
        <button aria-expanded="false">Other</button>
        <button aria-expanded="false">
          <span>Next</span>
        </button>
      </>,
    );
    const trigger = screen.getByRole('button', { name: 'chip' });
    fireEvent.mouseEnter(trigger);
    fireEvent.mouseMove(trigger);
    act(() => {
      vi.advanceTimersByTime(350);
    });
    const overlay = screen
      .getByText('payload')
      .closest<HTMLElement>('[data-trigger]')!;
    overlay.dataset.placement = 'bottom';
    vi.spyOn(trigger, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(0, 0, 100, 20),
    );
    vi.spyOn(overlay, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(0, 80, 100, 100),
    );
    const other = vi.spyOn(screen.getByText('Other'), 'getBoundingClientRect');
    fireEvent.mouseMove(document.body, { clientX: 40, clientY: 50 });
    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(screen.getByText('payload')).toBeTruthy();
    fireEvent.mouseMove(screen.getByText('Next'), { clientX: 40, clientY: 50 });
    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(screen.queryByText('payload')).toBeNull();
    expect(other).not.toHaveBeenCalled();
  });

  it('stays closed after it is dismissed until the pointer comes back', () => {
    render(<HoverPopover />);
    const trigger = screen.getByRole('button', { name: 'chip' });

    fireEvent.mouseEnter(trigger);
    fireEvent.mouseMove(trigger);
    act(() => {
      vi.advanceTimersByTime(350);
    });
    fireEvent.keyDown(screen.getByText('payload'), { key: 'Escape' });
    act(() => {
      vi.advanceTimersByTime(350);
    });
    expect(screen.queryByText('payload')).toBeNull();

    fireEvent.mouseMove(trigger);
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(screen.queryByText('payload')).toBeNull();

    fireEvent.mouseLeave(trigger);
    fireEvent.mouseEnter(trigger);
    fireEvent.mouseMove(trigger);
    act(() => {
      vi.advanceTimersByTime(350);
    });
    expect(screen.getByText('payload')).toBeTruthy();
  });

  it('stays closed when content moves under a still pointer', () => {
    render(<HoverPopover />);
    const trigger = screen.getByRole('button', { name: 'chip' });

    fireEvent.mouseEnter(trigger);
    act(() => {
      vi.advanceTimersByTime(1000);
    });

    expect(screen.queryByText('payload')).toBeNull();
  });
});
