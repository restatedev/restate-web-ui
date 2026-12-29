import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { IdleGap } from '@restate/features-invocation-ui';
import {
  CollapseIdleTimeToggle,
  IdleGapActionsProvider,
  IdleGapLabels,
} from './IdleGapBreaks';

const onAnalyticsEvent = vi.fn();

vi.mock('@restate/features-restate-context', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useRestateContext: () => ({ baseUrl: '', onAnalyticsEvent }),
}));

const MINUTE = 60_000;

function labelLayout(gap: IdleGap) {
  return {
    gaps: [gap],
    texts: ['Sleep 5m'],
    placements: [{ row: 0, isCompact: false, shiftPx: 0, left: 0, right: 60 }],
    toPx: (value: number) => value,
  } as unknown as Parameters<typeof IdleGapLabels>[0]['layout'];
}

describe('idle time events', () => {
  beforeEach(() => {
    onAnalyticsEvent.mockClear();
  });

  it('sends the new state when the idle time toggle is clicked', async () => {
    const onChange = vi.fn();
    render(
      <CollapseIdleTimeToggle isCollapsed breaks={3} onChange={onChange} />,
    );
    await userEvent.click(
      screen.getByRole('button', { name: 'Expand idle time' }),
    );
    expect(onChange).toHaveBeenCalledWith(false);
    expect(onAnalyticsEvent).toHaveBeenCalledWith('idle_time_toggled', {
      collapsed: false,
      breaks: 3,
    });
  });

  it('sends the kind and new state when a break is clicked', async () => {
    const toggleGap = vi.fn();
    const gap: IdleGap = {
      id: 0,
      start: 0,
      end: 5 * MINUTE,
      length: 5 * MINUTE,
      timelineStart: 0,
      timelineEnd: 100,
      isOpen: false,
      isExpanded: false,
      kind: 'sleep',
    };
    render(
      <IdleGapActionsProvider toggleGap={toggleGap}>
        <IdleGapLabels layout={labelLayout(gap)} />
      </IdleGapActionsProvider>,
    );
    await userEvent.click(screen.getByRole('button'));
    expect(toggleGap).toHaveBeenCalledWith([0]);
    expect(onAnalyticsEvent).toHaveBeenCalledWith('idle_break_toggled', {
      expanded: true,
      kind: 'sleep',
      open: false,
      pauses: 1,
    });
  });
});
