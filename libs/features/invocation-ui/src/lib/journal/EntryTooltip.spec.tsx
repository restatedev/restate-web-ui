import type { JournalEntryV2 } from '@restate/data-access-admin-api-spec';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { EntryTooltip } from './EntryTooltip';
import { JournalContextProvider } from './JournalContext';
import { COMPACT_DETAIL } from './useJournalDetail';

async function getTooltipText(
  entry: Partial<JournalEntryV2>,
  now: string,
  startLabel?: string,
) {
  const user = userEvent.setup();
  render(
    <EntryTooltip
      entry={entry as JournalEntryV2}
      now={Date.parse(now)}
      startLabel={startLabel}
    >
      <span>bar</span>
    </EntryTooltip>,
  );
  await user.hover(screen.getByText('bar'));
  const tooltip = await screen.findByRole('tooltip');
  return tooltip.textContent;
}

describe('EntryTooltip', () => {
  it('shows only the planned time while an invocation is scheduled', async () => {
    const text = await getTooltipText(
      {
        category: 'event',
        type: 'Scheduled',
        start: '2020-11-16T12:00:00Z',
        end: '2020-11-16T13:00:00Z',
        isPending: true,
      },
      '2020-11-16T12:10:00Z',
    );
    expect(text).toMatch(/1:00:00/);
    expect(text).not.toMatch(/Started|Ended|Duration/);
  });

  it('counts a pending entry until the given time without an end', async () => {
    const text = await getTooltipText(
      {
        category: 'command',
        type: 'OneWayCall',
        start: '2020-11-16T12:00:00Z',
        isPending: true,
      },
      '2020-11-16T12:10:00Z',
    );
    expect(text).toContain('Duration10m so far');
    expect(text).not.toContain('Ended');
  });

  it('names the start of an entry that has not run yet', async () => {
    const text = await getTooltipText(
      {
        category: 'command',
        type: 'OneWayCall',
        start: '2020-11-16T12:00:00Z',
        isPending: true,
      },
      '2020-11-16T12:10:00Z',
      'Queued',
    );
    expect(text).toMatch(/Queued.*12:00:00/);
    expect(text).not.toContain('Started');
  });

  it('counts a running step until the last update, not until a planned retry', async () => {
    const user = userEvent.setup();
    render(
      <JournalContextProvider
        invocationIds={[]}
        start={Date.parse('2026-08-17T12:00:00Z')}
        end={Date.parse('2026-08-17T12:17:24Z')}
        dataUpdatedAt={Date.parse('2026-08-17T12:03:37Z')}
        isLive={false}
        detail={COMPACT_DETAIL}
      >
        <EntryTooltip
          entry={
            {
              type: 'Run',
              category: 'command',
              start: '2026-08-17T12:00:00Z',
              isPending: true,
            } as JournalEntryV2
          }
        >
          <span>bar</span>
        </EntryTooltip>
      </JournalContextProvider>,
    );
    await user.hover(screen.getByText('bar'));
    const tooltip = await screen.findByRole('tooltip');
    expect(tooltip.textContent).toContain('3m 37s so far');
  });
});
