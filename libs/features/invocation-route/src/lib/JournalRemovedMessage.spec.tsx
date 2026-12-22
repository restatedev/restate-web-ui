import type {
  Invocation,
  JournalEntryV2,
} from '@restate/data-access-admin-api-spec';
import { lifeCycles } from '@restate/features-service-protocol';
import { SnapshotTimeProvider } from '@restate/util-snapshot-time';
import { render, screen } from '@testing-library/react';
import {
  hasRemovedJournal,
  JournalRemovedMessage,
} from './JournalRemovedMessage';

const completed: Invocation = {
  id: 'inv-completed',
  created_at: '2026-01-01T00:00:00.000Z',
  modified_at: '2026-01-01T00:00:01.000Z',
  scheduled_at: '2026-01-01T00:00:00.000Z',
  inboxed_at: '2026-01-01T00:00:00.000Z',
  running_at: '2026-01-01T00:00:00.500Z',
  completed_at: '2026-01-01T00:00:01.000Z',
  invoked_by: 'ingress',
  status: 'succeeded',
  target: 'ExampleService/run',
  target_handler_name: 'run',
  target_service_name: 'ExampleService',
  target_service_ty: 'service',
};

const input: JournalEntryV2 = { type: 'Input', category: 'command', index: 0 };

function withJournal(
  invocation: Invocation,
  storedEntries: JournalEntryV2[] = [],
) {
  return {
    ...invocation,
    journal: {
      entries: [...storedEntries, ...lifeCycles([], () => 1, invocation)],
    },
  };
}

function renderMessage(journal_retention: string, now: string) {
  render(
    <SnapshotTimeProvider lastSnapshot={new Date(now).getTime()}>
      <JournalRemovedMessage invocation={{ ...completed, journal_retention }} />
    </SnapshotTimeProvider>,
  );
  return screen
    .getByRole('heading', { name: 'Journal is no longer stored' })
    .parentElement?.textContent?.replace(/\s+/g, ' ');
}

describe('hasRemovedJournal', () => {
  it('is true when only the lifecycle rows are left after completion', () => {
    expect(hasRemovedJournal(withJournal(completed))).toBe(true);
    expect(
      hasRemovedJournal(withJournal({ ...completed, status: 'killed' })),
    ).toBe(true);
  });

  it('is false while the server still stores entries', () => {
    expect(hasRemovedJournal(withJournal(completed, [input]))).toBe(false);
  });

  it('is false before completion', () => {
    expect(
      hasRemovedJournal(
        withJournal({
          ...completed,
          completed_at: undefined,
          status: 'running',
        }),
      ),
    ).toBe(false);
  });

  it('is false until the journal has loaded', () => {
    expect(hasRemovedJournal(undefined)).toBe(false);
    expect(hasRemovedJournal(completed)).toBe(false);
  });
});

describe('JournalRemovedMessage', () => {
  it.each(['P0D', 'PT0S'])('explains a retention of %s', (retention) => {
    expect(renderMessage(retention, '2026-01-01T01:00:00.000Z')).toContain(
      'is 0, so the entries were deleted as soon as the invocation completed.',
    );
  });

  it('says when the retention ended', () => {
    expect(renderMessage('PT86400S', '2026-01-04T00:00:01.000Z')).toContain(
      'is 1d after completion. It ended 2d ago.',
    );
  });

  it('says the journal was purged when the retention has not ended', () => {
    const text = renderMessage('PT86400S', '2026-01-01T01:00:00.000Z');
    expect(text).toContain('It was purged before its');
    expect(text).not.toContain('ago');
  });
});
