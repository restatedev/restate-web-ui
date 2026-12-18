import type { JournalEntryV2 } from '@restate/data-access-admin-api-spec';
import { SnapshotTimeProvider } from '@restate/util-snapshot-time';
import { render } from '@testing-library/react';
import type { ComponentProps, ReactNode } from 'react';
import { Sleep } from './Sleep';

vi.mock('./EntryExpression', () => ({
  EntryExpression: ({ output }: { output?: ReactNode }) => (
    <div data-testid="output">{output}</div>
  ),
}));

type SleepProps = ComponentProps<typeof Sleep>;
type SleepEntry = SleepProps['entry'];

const SNAPSHOT = new Date('2026-12-18T12:42:46.000Z').getTime();

function at(offsetMs: number) {
  return new Date(SNAPSHOT + offsetMs).toISOString();
}

const MINUTE = 60_000;

function sleepEntry(fields: Partial<SleepEntry>): SleepEntry {
  return {
    category: 'command',
    type: 'Sleep',
    index: 14,
    commandIndex: 13,
    completionId: 4,
    start: at(-24 * 60 * MINUTE),
    isPending: true,
    ...fields,
  } as SleepEntry;
}

function invocation(
  fields: Record<string, unknown>,
  entries: JournalEntryV2[] = [],
) {
  return { ...fields, journal: { entries } } as SleepProps['invocation'];
}

function renderLabel(
  entry: SleepEntry,
  inv = invocation({ status: 'running' }),
) {
  const { getByTestId } = render(
    <SnapshotTimeProvider lastSnapshot={SNAPSHOT}>
      <Sleep entry={entry} invocation={inv} />
    </SnapshotTimeProvider>,
  );
  const wrapper = getByTestId('output').firstElementChild;
  return Array.from(wrapper?.children ?? [])
    .map((child) => child.textContent)
    .join(' ');
}

describe('Sleep', () => {
  it('counts a finished sleep from the moment it woke up', () => {
    expect(
      renderLabel(
        sleepEntry({
          isPending: false,
          wakeupAt: at(-30 * MINUTE),
          end: at(-2 * MINUTE),
        }),
      ),
    ).toBe('Woke up 2m ago');
  });

  it('falls back to the planned time when the wake-up time is unknown', () => {
    expect(
      renderLabel(sleepEntry({ isPending: false, wakeupAt: at(-5 * MINUTE) })),
    ).toBe('Woke up 5m ago');
  });

  it('says it never woke up when the sleep was completed with a failure', () => {
    expect(
      renderLabel(
        sleepEntry({
          isPending: false,
          resultType: 'failure',
          wakeupAt: at(5 * MINUTE),
        }),
      ),
    ).toBe("Didn't wake up");
  });

  it('counts down to an upcoming wake-up', () => {
    expect(renderLabel(sleepEntry({ wakeupAt: at(5 * MINUTE) }))).toBe(
      'Wakes up in 5m',
    );
  });

  it('says now while the timer is just about to fire', () => {
    expect(renderLabel(sleepEntry({ wakeupAt: at(-3_000) }))).toBe(
      'Wakes up now',
    );
  });

  it('says the sleep is late once the wake-up time has clearly passed', () => {
    expect(
      renderLabel(sleepEntry({ wakeupAt: at(-(27 * MINUTE + 34_000)) })),
    ).toBe('Should have woken up 27m 34s ago');
  });

  it('keeps a paused invocation late, since the timer still completes it', () => {
    expect(
      renderLabel(
        sleepEntry({ wakeupAt: at(-10 * MINUTE) }),
        invocation({ status: 'paused', modified_at: at(-20 * MINUTE) }),
      ),
    ).toBe('Should have woken up 10m ago');
  });

  it('says it never woke up when the invocation ended first', () => {
    expect(
      renderLabel(
        sleepEntry({ wakeupAt: at(13 * 24 * 60 * MINUTE) }),
        invocation({ status: 'completed', completed_at: at(-MINUTE) }),
      ),
    ).toBe("Didn't wake up");
  });

  it('says it never woke up when the invocation was cancelled during it', () => {
    const entry = sleepEntry({ wakeupAt: at(-MINUTE) });
    const cancel = {
      category: 'notification',
      type: 'Cancel',
      start: at(-5 * MINUTE),
    } as JournalEntryV2;
    expect(
      renderLabel(entry, invocation({ status: 'running' }, [entry, cancel])),
    ).toBe("Didn't wake up");
  });
});
