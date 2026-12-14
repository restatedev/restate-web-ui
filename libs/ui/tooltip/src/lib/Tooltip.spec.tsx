import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Button } from '@restate/ui-button';
import { DateTooltip } from './DateTooltip';
import { HoverTooltip } from './HoverTooltip';
import { TruncateWithTooltip } from './TruncateWithTooltip';
import { Tooltip } from './Tooltip';
import { TooltipContent } from './TooltipContent';
import { TooltipTrigger } from './TooltipTrigger';

describe('Tooltip', () => {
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
