import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Button } from '@restate/ui-button';
import { DateTooltip } from './DateTooltip';
import { HoverTooltip } from './HoverTooltip';
import { TruncateWithTooltip } from './TruncateWithTooltip';
import { Tooltip } from './Tooltip';
import { TooltipContent } from './TooltipContent';
import { TooltipTrigger } from './TooltipTrigger';

describe('Tooltip', () => {
  it('waits before opening on hover and closes soon after the pointer leaves', async () => {
    const user = userEvent.setup();
    render(
      <Tooltip>
        <TooltipTrigger>
          <Button variant="secondary">Refresh</Button>
        </TooltipTrigger>
        <TooltipContent>Reload the list</TooltipContent>
      </Tooltip>,
    );
    const button = screen.getByRole('button', { name: 'Refresh' });
    await user.click(document.body);
    await user.hover(button);
    await new Promise((resolve) => setTimeout(resolve, 250));
    expect(screen.queryByRole('tooltip')).toBeNull();
    await waitFor(() => expect(screen.getByRole('tooltip')).toBeTruthy(), {
      timeout: 1000,
    });
    await user.unhover(button);
    await waitFor(() => expect(screen.queryByRole('tooltip')).toBeNull(), {
      timeout: 300,
    });
  });

  it('opens on keyboard focus and closes on Escape', async () => {
    const user = userEvent.setup();
    render(
      <Tooltip>
        <TooltipTrigger>
          <Button variant="secondary">Retry now</Button>
        </TooltipTrigger>
        <TooltipContent>Runs the next attempt without waiting</TooltipContent>
      </Tooltip>,
    );
    await user.tab();
    expect(screen.getByRole('tooltip').textContent).toContain(
      'Runs the next attempt without waiting',
    );
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('tooltip')).toBeNull());
  });
});

describe('HoverTooltip', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('only measures the cursor anchor when showing the tooltip', () => {
    vi.useFakeTimers();
    render(
      <HoverTooltip followCursor delay={200} content="Execution time">
        Run
      </HoverTooltip>,
    );
    const trigger = screen.getByText('Run');
    const anchor = trigger.querySelector('span')!;
    const measure = vi
      .spyOn(trigger, 'getBoundingClientRect')
      .mockReturnValue(new DOMRect(10, 20, 100, 50));

    fireEvent.mouseEnter(trigger, { clientX: 13, clientY: 28 });
    fireEvent.mouseMove(trigger, { clientX: 50, clientY: 35 });
    expect(measure).not.toHaveBeenCalled();

    act(() => vi.advanceTimersByTime(200));
    expect(screen.getByRole('tooltip').textContent).toContain('Execution time');
    expect(anchor.style.left).toBe('40px');
    expect(anchor.style.top).toBe('15px');

    fireEvent.mouseMove(trigger, { clientX: 58, clientY: 41 });
    expect(anchor.style.left).toBe('48px');
    expect(anchor.style.top).toBe('21px');
  });

  it('waits 500 ms, then hands over to the next one at once', () => {
    vi.useFakeTimers();
    render(
      <>
        <HoverTooltip content="First detail">First</HoverTooltip>
        <HoverTooltip content="Second detail">Second</HoverTooltip>
      </>,
    );
    fireEvent.mouseEnter(screen.getByText('First'));
    act(() => vi.advanceTimersByTime(499));
    expect(screen.queryByRole('tooltip')).toBeNull();
    act(() => vi.advanceTimersByTime(1));
    expect(screen.getByRole('tooltip').textContent).toContain('First detail');

    fireEvent.mouseLeave(screen.getByText('First'));
    fireEvent.mouseEnter(screen.getByText('Second'));
    expect(screen.getByRole('tooltip').textContent).toContain('Second detail');
  });

  it('skips tooltip handoff and layout reads while scrolling', () => {
    vi.useFakeTimers();
    vi.setSystemTime(1000);
    const onOpenChange = vi.fn();
    render(
      <>
        <HoverTooltip content="Previous" delay={0}>
          Start
        </HoverTooltip>
        <HoverTooltip
          followCursor
          suppressOnScroll
          content="Next"
          onOpenChange={onOpenChange}
        >
          Finish
        </HoverTooltip>
      </>,
    );
    fireEvent.mouseEnter(screen.getByText('Start'));
    act(() => vi.advanceTimersByTime(1));
    expect(screen.getByRole('tooltip').textContent).toContain('Previous');

    const trigger = screen.getByText('Finish');
    const measure = vi.spyOn(trigger, 'getBoundingClientRect');
    fireEvent.wheel(trigger, { deltaY: 70 });
    fireEvent.mouseEnter(trigger);
    fireEvent.mouseMove(trigger, { clientX: 31, clientY: 42 });
    act(() => vi.advanceTimersByTime(600));
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(measure).not.toHaveBeenCalled();

    fireEvent.mouseLeave(trigger);
    act(() => vi.advanceTimersByTime(800));
    fireEvent.mouseEnter(trigger);
    expect(onOpenChange).toHaveBeenCalledWith(true);
  });

  it('does not open on keyboard focus', async () => {
    const user = userEvent.setup();
    render(
      <HoverTooltip content="Introspect">
        <Button variant="secondary">Open SQL</Button>
      </HoverTooltip>,
    );
    await user.tab();
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: 'Open SQL' }),
    );
    expect(screen.queryByRole('tooltip')).toBeNull();
  });
});

describe('DateTooltip', () => {
  it('only formats the full timestamp when opened', async () => {
    const user = userEvent.setup();
    const date = new Date('2026-08-17T12:00:00Z');
    const format = vi.spyOn(date, 'toISOString');
    render(
      <DateTooltip date={date} title="Created at">
        2m ago
      </DateTooltip>,
    );

    expect(format).not.toHaveBeenCalled();
    await user.hover(screen.getByText('2m ago'));
    expect((await screen.findByRole('tooltip')).textContent).toContain(
      'Created at',
    );
    expect(format).toHaveBeenCalled();
  });
});

describe('TruncateWithTooltip', () => {
  it('waits 900 ms, so passing over a row of IDs opens nothing', () => {
    vi.useFakeTimers();
    try {
      render(
        <TruncateWithTooltip alwaysShow tooltipContent="Full value">
          Short
        </TruncateWithTooltip>,
      );
      fireEvent.mouseEnter(screen.getByText('Short').parentElement!);
      act(() => vi.advanceTimersByTime(899));
      expect(screen.queryByRole('tooltip')).toBeNull();
      act(() => vi.advanceTimersByTime(1));
      expect(screen.getByRole('tooltip').textContent).toContain('Full value');
    } finally {
      vi.useRealTimers();
    }
  });

  it('can open, dismiss and reopen a lazily mounted tooltip', async () => {
    const user = userEvent.setup();
    render(
      <TruncateWithTooltip
        alwaysShow
        delay={0}
        closeDelay={0}
        tooltipContent="Full value"
      >
        Short
      </TruncateWithTooltip>,
    );
    const trigger = screen.getByText('Short');
    for (let i = 0; i < 2; i++) {
      await user.hover(trigger);
      expect((await screen.findByRole('tooltip')).textContent).toContain(
        'Full value',
      );
      await user.unhover(trigger);
      await waitFor(() => expect(screen.queryByRole('tooltip')).toBeNull());
    }
  });
});
