import { describe, expect, it, vi } from 'vitest';
import { UI_ERROR_CODES } from '@restate/util-errors';
import * as convertJournalModule from '../../../convertJournalV2.js';
import {
  clearJournalCache,
  getCachedJournal,
  journalCacheKey,
} from '../../journalCache.js';
import {
  invocationJournalQuery,
  type InvocationJournal,
} from '../../getInvocationJournalV2.js';
import {
  createInvocationV2QueryTestHarness,
  createTestContext,
  rawInvocation,
} from './testUtils.js';

vi.mock('../../../convertJournalV2.js', async (importOriginal) => {
  const original =
    await importOriginal<typeof import('../../../convertJournalV2.js')>();
  return { ...original, convertJournalV2: vi.fn(original.convertJournalV2) };
});

function at(second: number) {
  return new Date(Date.UTC(2026, 0, 1, 0, 0, second)).toISOString();
}

function row(index: number, entryType: string, lite: unknown) {
  return {
    id: 'inv-a',
    index,
    appended_at: at(index),
    entry_type: entryType,
    version: 2,
    entry_lite_json: JSON.stringify(lite),
  } as Record<string, unknown> & { index: number };
}

const input = () => row(0, 'Command: Input', { Command: { Input: {} } });
const run = (index: number, id: number) =>
  row(index, 'Command: Run', {
    Command: { Run: { completion_id: id, name: `step-${id}` } },
  });
const runDone = (index: number, id: number) =>
  row(index, 'Notification: Run', {
    Notification: {
      ty: { Completion: 'Run' },
      id: { CompletionId: id },
      result: 'Success',
    },
  });
const failure = (second: number) => ({
  after_journal_entry_index: 1,
  appended_at: at(second),
  event_type: 'TransientError',
  event_json: JSON.stringify({
    ty: 'TransientError',
    error_code: 500,
    error_message: `failure at ${second}`,
    related_command_index: 1,
  }),
});
const invocationRow = (overrides: Record<string, unknown> = {}) =>
  rawInvocation('inv-a', { status: 'running', journal_size: 3, ...overrides });

type Server = {
  invocation?: Record<string, unknown>;
  rows: (Record<string, unknown> & { index: number })[];
  events: Record<string, unknown>[];
  vqueueStatus?: Record<string, unknown>;
};

function serve(server: Server) {
  return (statement: string) => {
    if (statement.includes('FROM sys_invocation WHERE')) {
      return server.invocation ? [server.invocation] : [];
    }
    if (statement.includes('FROM sys_journal WHERE')) {
      const from = Number(/AND index >= (\d+)/.exec(statement)?.[1] ?? 0);
      return server.rows.filter((r) => r.index >= from);
    }
    if (statement.includes('FROM sys_vqueue_entry_status')) {
      return server.vqueueStatus ? [server.vqueueStatus] : [];
    }
    if (/from sys_journal_events where/i.test(statement)) {
      const events = server.events.toSorted((a, b) =>
        String(a['appended_at']).localeCompare(String(b['appended_at'])),
      );
      const since = /AND appended_at >= '([^']+)'/.exec(statement)?.[1];
      if (!since) return events;
      return [
        ...events.filter((event) => String(event['appended_at']) >= since),
        {
          total: events.filter(({ event_type }) =>
            statement.includes(`'${event_type}'`),
          ).length,
        },
      ];
    }
    return [];
  };
}

const withoutDuration = ({ duration: _duration, ...data }: InvocationJournal) =>
  data;

function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(deepFreeze);
  }
  return value;
}
const TAIL = expect.stringContaining('AND index >=');
const FULL = expect.stringContaining("WHERE id = 'inv-a' ORDER BY index");

describe('invocationJournalQuery incremental polling', () => {
  const { sql, setResponder } = createInvocationV2QueryTestHarness();
  const convertJournalV2 = vi.mocked(convertJournalModule.convertJournalV2);

  const poll = async (invocationId = 'inv-a') =>
    deepFreeze(
      await invocationJournalQuery.fn(createTestContext(), {
        invocationId,
        withVqueueSnapshot: true,
      }),
    );

  async function start(server: Server) {
    setResponder(serve(server));
    const first = await poll();
    sql.length = 0;
    convertJournalV2.mockClear();
    return first;
  }

  const eventQueries = () =>
    sql.filter((statement) => statement.includes('FROM sys_journal_events '));

  async function expectSameAsFullFetch(data: InvocationJournal) {
    clearJournalCache();
    expect(withoutDuration(data)).toEqual(withoutDuration(await poll()));
  }

  const journalQueries = () =>
    sql.filter((statement) => statement.includes('FROM sys_journal '));
  const count = (table: RegExp) =>
    sql.filter((statement) => table.test(statement)).length;

  it('fetches only the rows and events from the last known one on', async () => {
    const server: Server = {
      invocation: invocationRow(),
      rows: [input(), run(1, 1)],
      events: [failure(5)],
    };
    await start(server);
    server.rows.push(runDone(2, 1));
    const data = await poll();

    expect(sql.filter((statement) => /sys_journal(_events)? /i.test(statement)))
      .toMatchInlineSnapshot(`
      [
        "SELECT id, index, appended_at, entry_type, name, raw_length, entry_lite_json,  version, completed, sleep_wakeup_at, invoked_id, invoked_target, promise_name FROM sys_journal WHERE id = 'inv-a' AND index >= 1 ORDER BY index",
        "SELECT after_journal_entry_index, appended_at, event_type, event_json, NULL AS total FROM sys_journal_events WHERE id = 'inv-a' AND event_type IN ('Paused', 'TransientError', 'Suspended') AND appended_at >= '2026-01-01T00:00:05.000Z' UNION ALL SELECT NULL, NULL, NULL, NULL, count(*) FROM sys_journal_events WHERE id = 'inv-a' AND event_type IN ('Paused', 'TransientError', 'Suspended') ORDER BY appended_at",
      ]
    `);
    expect(data.journal?.entries).toContainEqual(
      expect.objectContaining({
        index: 1,
        isPending: false,
        completionIndex: 2,
      }),
    );
    await expectSameAsFullFetch(data);
  });

  it('ignores tracing events before assigning indices and caching the journal', async () => {
    const trace = (event_type: string) => ({ event_type, event_json: '{}' });
    const server: Server = {
      invocation: invocationRow(),
      rows: [input(), run(1, 1), runDone(2, 1)],
      events: [
        trace('AttemptStarted'),
        trace('SpanStarted'),
        failure(5),
        trace('ActionRecorded'),
        { ...failure(6), event_type: 'Suspended' },
        trace('SpanEnded'),
        { ...failure(7), event_type: 'Paused' },
        trace('AttemptEnded'),
      ],
    };

    const data = await start(server);
    const entries = data.journal?.entries;
    expect(entries).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: 'Run', index: 1, completionIndex: 2 }),
        expect.objectContaining({ type: 'Event: TransientError', index: 3 }),
        expect.objectContaining({ type: 'Event: Suspended', index: 4 }),
        expect.objectContaining({ type: 'Event: Paused', index: 5 }),
        expect.objectContaining({ type: 'Suspended', index: 6 }),
        expect.objectContaining({ type: 'Paused', index: 7 }),
      ]),
    );
    expect(entries).not.toContainEqual(
      expect.objectContaining({ event_type: expect.anything() }),
    );

    server.events.push(trace('UnknownEvent'));
    const next = await poll();
    expect(convertJournalV2).not.toHaveBeenCalled();
    expect(next.journal?.entries).toEqual(entries);
  });

  it('reuses the converted entries when nothing changed', async () => {
    const first = await start({
      invocation: invocationRow(),
      rows: [input(), run(1, 1), runDone(2, 1)],
      events: [failure(5)],
    });
    const second = await poll();

    expect(convertJournalV2).not.toHaveBeenCalled();
    expect(second.journal?.entries).toBe(first.journal?.entries);
  });

  it('keeps the entries that did not change', async () => {
    const server: Server = {
      invocation: invocationRow(),
      rows: [
        input(),
        run(1, 1),
        row(2, 'Notification: Run', {
          Notification: {
            ty: { Completion: 'Run' },
            id: { CompletionId: 1 },
            result: { Failure: { code: 500, message: 'boom' } },
          },
        }),
      ],
      events: [],
    };
    const find = ({ journal }: InvocationJournal, index: number) =>
      journal?.entries.find((entry) => entry.index === index);
    const first = await start(server);
    server.rows.push(run(3, 2));
    const second = await poll();

    expect(find(second, 3)).toMatchObject({ type: 'Run' });
    expect(find(second, 0)).toBe(find(first, 0));
    expect(find(second, 1)).toMatchObject({ error: { message: 'boom' } });
    expect(find(second, 1)).toBe(find(first, 1));
  });

  it.each<[string, (server: Server) => void]>([
    ['a new event', (s) => s.events.push(failure(6))],
    ['an event with an earlier timestamp', (s) => (s.events[0] = failure(4))],
    ['events sharing a timestamp in a new order', (s) => s.events.reverse()],
    [
      'the invocation row',
      (s) => {
        s.invocation = invocationRow({
          status: 'backing-off',
          last_failure: 'boom',
          last_failure_related_command_index: 1,
        });
      },
    ],
    [
      'the queue status',
      (s) => {
        s.vqueueStatus = { entry_id: 'inv-a', stage: 'suspended' };
      },
    ],
  ])('converts again from the tail after a change in %s', async (_, change) => {
    const server: Server = {
      invocation: invocationRow({ status: 'backing-off' }),
      rows: [input(), run(1, 1)],
      events: [failure(5), { ...failure(5), event_type: 'Paused' }],
      vqueueStatus: { entry_id: 'inv-a', stage: 'running' },
    };
    await start(server);
    change(server);
    const data = await poll();

    expect(convertJournalV2).toHaveBeenCalled();
    expect(journalQueries()).toEqual([TAIL]);
    await expectSameAsFullFetch(data);
  });

  it.each<[string, (server: Server) => void]>([
    [
      'the last known row was replaced at another time',
      (s) => {
        s.rows = [
          input(),
          run(1, 1),
          { ...runDone(2, 1), appended_at: at(30) },
        ];
      },
    ],
    [
      'the last known row was replaced by another type',
      (s) => {
        s.rows = [input(), run(1, 1), run(2, 2)];
      },
    ],
    [
      'the journal shrank',
      (s) => {
        s.rows = [input()];
        s.invocation = invocationRow({ journal_size: 1 });
      },
    ],
    [
      'the invocation reports fewer entries',
      (s) => {
        s.invocation = invocationRow({ journal_size: 2 });
      },
    ],
    [
      'the invocation was recreated under the same id',
      (s) => {
        s.invocation = invocationRow({ created_at: at(40) });
      },
    ],
    ['new rows leave a gap', (s) => s.rows.push(runDone(4, 1))],
  ])('re-reads only the journal when %s', async (_, change) => {
    const server: Server = {
      invocation: invocationRow(),
      rows: [input(), run(1, 1), runDone(2, 1)],
      events: [],
    };
    await start(server);
    change(server);
    const data = await poll();

    expect(journalQueries()).toEqual([TAIL, FULL]);
    expect(count(/FROM sys_invocation/)).toBe(1);
    expect(count(/FROM sys_vqueue_entry_status/)).toBe(1);
    expect(count(/from sys_journal_events/i)).toBe(1);
    await expectSameAsFullFetch(data);
  });

  describe('events', () => {
    const TAIL_EVENTS = expect.stringContaining('AND appended_at >=');
    const ALL_EVENTS = expect.not.stringContaining('AND appended_at >=');
    const errors = ({ journal }: InvocationJournal) =>
      journal?.entries.filter(({ type }) => type === 'Event: TransientError')
        .length;

    it.each<[string, (server: Server) => void, number]>([
      ['nothing new', () => undefined, 2],
      ['a new event', (s) => s.events.push(failure(6)), 3],
      [
        'another event at the last known time',
        (s) => s.events.push({ ...failure(5), after_journal_entry_index: 2 }),
        3,
      ],
      [
        'the same event again at the last known time',
        (s) => s.events.push(failure(5)),
        3,
      ],
    ])('reads only the last ones with %s', async (_, change, total) => {
      const server: Server = {
        invocation: invocationRow(),
        rows: [input(), run(1, 1)],
        events: [failure(4), failure(5)],
      };
      await start(server);
      change(server);
      const data = await poll();

      expect(errors(data)).toBe(total);
      expect(eventQueries()).toEqual([TAIL_EVENTS]);
      await expectSameAsFullFetch(data);
    });

    it.each<[string, (server: Server) => void, number]>([
      [
        'an event came with an earlier time, after the clock went back',
        (s) => s.events.push(failure(3)),
        3,
      ],
      ['an older event is gone', (s) => s.events.shift(), 1],
      ['all events are gone', (s) => (s.events = []), 0],
      [
        'the invocation was recreated under the same id',
        (s) => {
          s.invocation = invocationRow({ created_at: at(40) });
          s.events = [failure(41), failure(42)];
        },
        2,
      ],
    ])('reads all of them when %s', async (_, change, total) => {
      const server: Server = {
        invocation: invocationRow(),
        rows: [input(), run(1, 1)],
        events: [failure(4), failure(5)],
      };
      await start(server);
      change(server);
      const data = await poll();

      expect(errors(data)).toBe(total);
      expect(eventQueries()).toEqual([TAIL_EVENTS, ALL_EVENTS]);
      await expectSameAsFullFetch(data);
    });

    it('stays equal to a full read over many refreshes with a jumping clock', async () => {
      const server: Server = {
        invocation: invocationRow(),
        rows: [input(), run(1, 1)],
        events: [],
      };
      await start(server);
      for (const second of [9, 9, 10, 4, 5, 10, 11, 11, 11, 2, 12, 13]) {
        server.events.push(failure(second));
        const data = await poll();
        const cached = getCachedJournal(
          journalCacheKey('http://query.test', 'inv-a'),
        );
        expect(cached?.events).toEqual(
          server.events.toSorted((a, b) =>
            String(a['appended_at']).localeCompare(String(b['appended_at'])),
          ),
        );
        expect(errors(data)).toBe(server.events.length);
      }
    });

    it('continues from the last good refresh after a failed one', async () => {
      const server: Server = {
        invocation: invocationRow(),
        rows: [input(), run(1, 1)],
        events: [failure(4), failure(5)],
      };
      await start(server);
      server.events.push(failure(6));
      setResponder((statement) => {
        if (statement.includes('FROM sys_journal_events ')) {
          throw new Error('connection lost');
        }
        return serve(server)(statement);
      });
      await poll().catch(() => undefined);
      setResponder(serve(server));
      server.events.push(failure(7));
      sql.length = 0;
      const data = await poll();

      expect(eventQueries()).toEqual([
        expect.stringContaining(`AND appended_at >= '${at(5)}'`),
      ]);
      expect(errors(data)).toBe(4);
      await expectSameAsFullFetch(data);
    });

    it('keeps the events of two invocations apart', async () => {
      const server: Server = {
        invocation: invocationRow(),
        rows: [input(), run(1, 1)],
        events: [failure(4), failure(5)],
      };
      await start(server);
      await poll('inv-b');
      await poll();

      expect(eventQueries()).toEqual([
        expect.stringMatching(/WHERE id = 'inv-b' (?!.*appended_at >=)/),
        TAIL_EVENTS,
      ]);
    });
  });

  it('skips the tail for a minute after a fallback', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const server: Server = {
      invocation: invocationRow(),
      rows: [input(), run(1, 1), runDone(2, 1)],
      events: [],
    };
    await start(server);
    server.rows = [input(), run(1, 1), { ...run(2, 2), appended_at: at(30) }];
    await poll();
    vi.setSystemTime(Date.now() + 59_000);
    await poll();
    vi.setSystemTime(Date.now() + 2_000);
    await poll();

    expect(journalQueries()).toEqual([TAIL, FULL, FULL, TAIL]);
  });

  it('leaves the cached rows untouched while converting', async () => {
    const server: Server = {
      invocation: invocationRow(),
      rows: [
        input(),
        run(1, 1),
        {
          ...row(2, 'Notification: Signal', {
            Notification: { id: { SignalIndex: 5 }, result: 'Void' },
          }),
          raw_length: 7,
        },
      ],
      events: [failure(5)],
    };
    await start(server);
    const cached = getCachedJournal(
      journalCacheKey('http://query.test', 'inv-a'),
    );
    [...(cached?.rows ?? []), ...(cached?.events ?? [])].forEach((r) =>
      Object.freeze(r),
    );
    server.rows.push(runDone(3, 1));

    await expectSameAsFullFetch(await poll());
  });

  it('serves overlapping polls from the same cached journal', async () => {
    const server: Server = {
      invocation: invocationRow(),
      rows: [input(), run(1, 1)],
      events: [],
    };
    await start(server);
    server.rows.push(runDone(2, 1));
    const [a, b] = await Promise.all([poll(), poll()]);
    const c = await poll();

    expect(journalQueries()).toEqual([TAIL, TAIL, TAIL]);
    expect(withoutDuration(b)).toEqual(withoutDuration(a));
    await expectSameAsFullFetch(c);
  });

  it('fetches in full again once the invocation was gone or completed', async () => {
    const server: Server = {
      invocation: invocationRow(),
      rows: [input(), run(1, 1)],
      events: [],
    };
    await start(server);
    server.invocation = undefined;
    await expect(poll()).rejects.toMatchObject({
      status: 404,
      restateCode: UI_ERROR_CODES.invocationNotFound,
    });
    server.invocation = invocationRow();
    await poll();
    server.invocation = invocationRow({
      status: 'completed',
      completion_result: 'success',
      completed_at: at(10),
    });
    await poll();
    await poll();

    expect(journalQueries()).toEqual([TAIL, FULL, TAIL, FULL]);
  });

  it('keeps fetching V1 journals in full with raw', async () => {
    await start({
      invocation: invocationRow(),
      rows: [
        { ...input(), entry_type: 'Input', version: 1 },
        { ...run(1, 1), entry_type: 'Run', version: 1 },
      ],
      events: [],
    });
    await poll();

    expect(journalQueries()).toEqual([
      FULL,
      expect.stringMatching(/raw, version.*WHERE id = 'inv-a' ORDER BY index/),
    ]);
    expect(count(/FROM sys_invocation WHERE/)).toBe(1);
    expect(count(/from sys_journal_events where/i)).toBe(1);
    expect(count(/FROM sys_vqueue_entry_status/)).toBe(1);
  });

  describe('isComplete', () => {
    const completed = (journal_size: number) =>
      invocationRow({
        status: 'completed',
        completion_result: 'success',
        completed_at: at(10),
        journal_size,
      });
    const output = (index: number) =>
      row(index, 'Command: Output', { Command: { Output: {} } });
    const getInvocationOutput = row(1, 'Command: GetInvocationOutput', {
      Command: { GetInvocationOutput: {} },
    });
    const isComplete = async () => (await poll()).journal?.isComplete;

    it('counts rows that have no entry in the response', async () => {
      const data = await start({
        invocation: completed(3),
        rows: [input(), getInvocationOutput, output(2)],
        events: [],
      });
      const { entries = [], isComplete } = data.journal ?? {};

      expect(
        entries.filter(({ category }) => category === 'command'),
      ).toHaveLength(2);
      expect(isComplete).toBe(true);
    });

    it('waits for the last rows when the invocation completes between polls', async () => {
      const server: Server = {
        invocation: invocationRow({ journal_size: 1 }),
        rows: [input()],
        events: [],
      };
      await start(server);
      server.invocation = completed(3);
      server.rows.push(run(1, 1));
      expect(await isComplete()).toBe(false);
      server.rows.push(output(2));
      expect(await isComplete()).toBe(true);
      expect(journalQueries()).toEqual([TAIL, FULL]);
    });

    it('reads a tail that completes the cached journal', async () => {
      const server: Server = {
        invocation: invocationRow({ journal_size: 1 }),
        rows: [input()],
        events: [],
      };
      await start(server);
      server.invocation = completed(3);
      server.rows.push(getInvocationOutput, output(2));

      expect(await isComplete()).toBe(true);
      expect(journalQueries()).toEqual([TAIL]);
    });

    it('is true for a purged journal', async () => {
      const server: Server = {
        invocation: invocationRow({ journal_size: 1 }),
        rows: [input()],
        events: [],
      };
      await start(server);
      server.invocation = completed(0);
      server.rows = [];

      expect(await isComplete()).toBe(true);
    });

    it('is true for a V1 journal, whose commands the server does not count', async () => {
      const data = await start({
        invocation: { ...completed(2), journal_commands_size: 1 },
        rows: [
          { ...input(), entry_type: 'Input', version: 1 },
          { ...run(1, 1), entry_type: 'Run', version: 1 },
        ],
        events: [],
      });

      expect(data.journal?.isComplete).toBe(true);
    });
  });
});
