import type {
  JournalEntryV2,
  JournalRawEntry,
  operations,
} from '@restate/data-access-admin-api-spec';
import { UI_ERROR_CODES } from '@restate/util-errors';
import {
  convertInvocationV2,
  type TransientError,
} from '../convertInvocation.js';
import { convertJournalV2, JOURNAL_EVENT_TYPES } from '../convertJournalV2.js';
import {
  createFutureEntries,
  createFutureEntriesRegistry,
} from '../futureEntries.js';
// eslint-disable-next-line no-restricted-imports
import {
  type JournalEntryConversionContext,
  type JournalRawEntryWithCommandIndex,
  lifeCycles,
} from '@restate/features-service-protocol';
import {
  type QueryContext,
  invocationSelectColumns,
  quoteSqlString,
} from './shared.js';
import {
  appendJournalEvents,
  appendJournalRows,
  deleteCachedJournal,
  getCachedJournal,
  isCacheableJournal,
  isJournalReplaced,
  isSameJournalEvents,
  journalCacheKey,
  type JournalEventRow,
  noteJournalFallback,
  setCachedJournal,
} from './journalCache.js';
import { toVqueueStatus } from './vqueue.js';
import {
  focusEntryQuery,
  getVqueueSnapshot,
  type FocusEntryRow,
} from './getVqueue.js';

type InvocationJournalV2Response =
  operations['get_invocation_journal_v2']['responses']['200']['content']['application/json'];
type InvocationV2 = ReturnType<typeof convertInvocationV2>;

const journalEventTypesSql = [...JOURNAL_EVENT_TYPES]
  .map(quoteSqlString)
  .join(', ');

function sortJournalEntries(entries: JournalEntryV2[]) {
  const timestampCache = new Map<JournalEntryV2, number>();
  const getTimestamp = (entry: JournalEntryV2): number => {
    let cached = timestampCache.get(entry);
    if (cached === undefined) {
      cached =
        typeof entry.start === 'string' ? new Date(entry.start).getTime() : 0;
      timestampCache.set(entry, cached);
    }
    return cached;
  };

  entries.sort((a, b) => {
    if (
      typeof a.index === 'number' &&
      typeof b.index === 'number' &&
      ((a.category === 'command' && b.category === 'command') ||
        (a.category === 'event' && b.category === 'event') ||
        ['Created', 'Pending', 'Scheduled'].includes(a.type as string) ||
        ['Created', 'Pending', 'Scheduled'].includes(b.type as string))
    ) {
      return a.index - b.index;
    } else if (typeof a.start === 'string' && typeof b.start === 'string') {
      if (
        a.start === b.start &&
        a.type === 'Running' &&
        b.category === 'command'
      ) {
        return -1;
      }
      if (
        a.start === b.start &&
        b.type === 'Running' &&
        a.category === 'command'
      ) {
        return 1;
      }
      return getTimestamp(a) - getTimestamp(b);
    } else {
      return 0;
    }
  });

  return entries;
}

function createSyntheticIndexAllocator(
  ...entryGroups: { index?: unknown }[][]
) {
  let nextIndex = 0;
  for (const entries of entryGroups) {
    for (const entry of entries) {
      if (typeof entry.index === 'number' && entry.index >= nextIndex) {
        nextIndex = entry.index + 1;
      }
    }
  }

  return () => nextIndex++;
}

// The most recent transient-error event (rows are ordered by appended_at ASC,
// so scan from the end). Parsed defensively so a malformed event can't break
// the journal response.
function getLastTransientError(
  rows: { event_type?: string; event_json?: string }[],
): TransientError | undefined {
  const event = rows.findLast(
    (row) => row?.event_type === 'TransientError' && Boolean(row.event_json),
  );
  if (!event?.event_json) {
    return undefined;
  }
  try {
    return JSON.parse(event.event_json) as TransientError;
  } catch {
    return undefined;
  }
}

function getLastPausedFailure(
  rows: { event_type?: string; event_json?: string }[],
): TransientError | undefined {
  const event = rows.findLast(
    (row) => row?.event_type === 'Paused' && Boolean(row.event_json),
  );
  if (!event?.event_json) {
    return undefined;
  }
  try {
    return (JSON.parse(event.event_json) as { last_failure?: TransientError })
      .last_failure;
  } catch {
    return undefined;
  }
}

function convertJournalEntries(
  journalRows: JournalRawEntry[],
  eventRows: JournalEventRow[],
  invocation: InvocationV2,
) {
  const futureEntriesRegistry = createFutureEntriesRegistry(invocation);
  const conversionContext: JournalEntryConversionContext = {
    future: futureEntriesRegistry,
    completionEntryById: new Map<number, JournalEntryV2>(),
    signalEntryByIndex: new Map<number, JournalEntryV2>(),
    signalEntriesByName: new Map<string, JournalEntryV2[]>(),
  };

  let commandCount = 0;
  const eventsEntries = eventRows.map(
    (entry, i) =>
      ({
        ...entry,
        entry_type: `Event: ${entry.event_type}`,
        index: journalRows.length + i,
      }) as JournalRawEntry,
  );
  const allocateSyntheticIndex = createSyntheticIndexAllocator(
    journalRows,
    eventsEntries,
  );
  const lifeCycleEntries = lifeCycles(
    eventsEntries,
    allocateSyntheticIndex,
    invocation,
  );

  const journalAndEventEntries = [...journalRows, ...eventsEntries];

  const entriesWithCommandIndex: (
    | JournalRawEntryWithCommandIndex
    | JournalEntryV2
  )[] = [];
  for (const rawEntry of journalAndEventEntries) {
    if (rawEntry.entry_type?.startsWith('Command:')) {
      entriesWithCommandIndex.push({
        ...rawEntry,
        command_index: commandCount,
      });
      commandCount++;
    } else {
      entriesWithCommandIndex.push(rawEntry);
    }
  }

  const entries: JournalEntryV2[] = [];
  for (let i = entriesWithCommandIndex.length - 1; i >= 0; i--) {
    const entry = entriesWithCommandIndex[i];
    if (entry && 'entry_type' in entry) {
      const convertedEntry = convertJournalV2(
        entry,
        entries,
        invocation,
        conversionContext,
      );
      if (convertedEntry) {
        entries.push(convertedEntry);
      }
    } else if (entry) {
      entries.push(entry);
    }
  }
  entries.reverse();

  const futureEntries = createFutureEntries(
    futureEntriesRegistry,
    conversionContext,
    allocateSyntheticIndex,
  );
  return sortJournalEntries([
    ...entries,
    ...futureEntries,
    ...lifeCycleEntries,
  ]);
}

function journalEntriesSql(
  invocationIdSql: string,
  includeRaw: boolean,
  fromIndex?: number,
) {
  return `SELECT id, index, appended_at, entry_type, name, raw_length, entry_lite_json, ${includeRaw ? 'raw,' : ''} version, completed, sleep_wakeup_at, invoked_id, invoked_target, promise_name FROM sys_journal WHERE id = ${invocationIdSql}${typeof fromIndex === 'number' ? ` AND index >= ${fromIndex}` : ''} ORDER BY index`;
}

function journalEventsSql(invocationIdSql: string, since?: string) {
  const columns =
    'after_journal_entry_index, appended_at, event_type, event_json';
  const from = `FROM sys_journal_events WHERE id = ${invocationIdSql} AND event_type IN (${journalEventTypesSql})`;
  return since === undefined
    ? `SELECT ${columns} ${from} ORDER BY appended_at`
    : `SELECT ${columns}, NULL AS total ${from} AND appended_at >= ${quoteSqlString(since)} UNION ALL SELECT NULL, NULL, NULL, NULL, count(*) ${from} ORDER BY appended_at`;
}

function supportedJournalEvents(rows: JournalEventRow[]) {
  return rows.filter(
    (row) => row.event_type && JOURNAL_EVENT_TYPES.has(row.event_type),
  );
}

function journalResponseBody(
  invocation: Omit<InvocationJournalV2Response, 'journal'>,
  entriesJson: string,
  isComplete: boolean,
  version: number | undefined,
) {
  const invocationJson = JSON.stringify(invocation);
  const journalJson = `{"entries":${entriesJson},"isComplete":${isComplete}${
    version === undefined ? '' : `,"version":${JSON.stringify(version)}`
  }}`;
  return invocationJson === '{}'
    ? `{"journal":${journalJson}}`
    : `${invocationJson.slice(0, -1)},"journal":${journalJson}}`;
}

export async function getInvocationJournalV2(
  this: QueryContext,
  invocationId: string,
  withVqueueSnapshot = true,
): Promise<Response> {
  const requestTime = new Date().toISOString();
  const invocationIdSql = quoteSqlString(invocationId);
  const cacheKey = journalCacheKey(this.baseUrl, invocationId);
  const cached = getCachedJournal(cacheKey);
  const eventsSince = cached?.events.at(-1)?.appended_at;
  const [invocationQuery, journalQuery, eventsQuery, focusEntryQueryResult] =
    await Promise.all([
      this.query(
        `SELECT ${invocationSelectColumns(this).join(', ')} FROM sys_invocation WHERE id = ${invocationIdSql}`,
        'invocations/get',
      ),
      this.query(
        journalEntriesSql(invocationIdSql, false, cached?.rows.at(-1)?.index),
        'invocations/journal-entries',
      ),
      this.query(
        journalEventsSql(invocationIdSql, eventsSince),
        'invocations/journal-events',
      ),
      this.query(focusEntryQuery(invocationId), 'vqueues/focus-entry'),
    ]);

  const rawInvocation = invocationQuery.rows.at(0);
  let journalRows = journalQuery.rows as JournalRawEntry[];
  let eventRows = supportedJournalEvents(eventsQuery.rows);
  if (cached && rawInvocation) {
    const mergedRows = isJournalReplaced(cached, rawInvocation)
      ? undefined
      : appendJournalRows(cached.rows, journalRows);
    if (!mergedRows) {
      deleteCachedJournal(cacheKey);
      noteJournalFallback(cacheKey);
    }
    const mergedEvents =
      eventsSince === undefined
        ? eventRows
        : mergedRows &&
          appendJournalEvents(
            cached.events,
            eventRows,
            eventsQuery.rows.find((row) => !row.event_type)?.total,
          );
    const [fullJournalQuery, fullEventsQuery] = await Promise.all([
      mergedRows
        ? undefined
        : this.query(
            journalEntriesSql(invocationIdSql, false),
            'invocations/journal-entries',
          ),
      mergedEvents
        ? undefined
        : this.query(
            journalEventsSql(invocationIdSql),
            'invocations/journal-events',
          ),
    ]);
    journalRows = mergedRows ?? (fullJournalQuery?.rows as JournalRawEntry[]);
    eventRows =
      mergedEvents ?? supportedJournalEvents(fullEventsQuery?.rows ?? []);
    if (isSameJournalEvents(cached.events, eventRows)) {
      eventRows = cached.events;
    }
  }

  const includeRaw = journalRows.some(
    (entry) =>
      (!entry.version || entry.version === 1) && entry.entry_type !== 'Input',
  );

  if (includeRaw) {
    const rawJournalQuery = await this.query(
      journalEntriesSql(invocationIdSql, true),
      'invocations/journal-entries',
    );
    journalRows = rawJournalQuery.rows as JournalRawEntry[];
  }

  const focusEntry = focusEntryQueryResult.rows.at(0) as
    | FocusEntryRow
    | undefined;
  const vqueueStatus = focusEntry?.entry_id
    ? toVqueueStatus(focusEntry)
    : undefined;
  const invocation = rawInvocation
    ? convertInvocationV2(
        rawInvocation,
        vqueueStatus,
        requestTime,
        getLastTransientError(eventRows),
        getLastPausedFailure(eventRows),
      )
    : undefined;
  if (!invocation) {
    deleteCachedJournal(cacheKey);
    return new Response(
      JSON.stringify({
        message: `Invocation '${invocationId}' not found`,
        restate_code: UI_ERROR_CODES.invocationNotFound,
      }),
      {
        status: 404,
        statusText: 'Not found',
        headers: { 'Content-Type': 'application/json' },
      },
    );
  }

  const vqueueId = invocation.vqueue?.vqueue_id ?? invocation.vqueue_id;
  const vqueueSnapshot =
    withVqueueSnapshot && vqueueId
      ? await getVqueueSnapshot.call(this, vqueueId, invocation.id, {
          focusedInvocation: invocation,
          focusEntry: focusEntry ?? null,
          requestTime,
        })
      : undefined;

  const entriesKey = JSON.stringify([rawInvocation, vqueueStatus ?? null]);
  const entriesJson =
    cached &&
    cached.rows === journalRows &&
    cached.events === eventRows &&
    cached.entriesKey === entriesKey
      ? cached.entriesJson
      : JSON.stringify(
          convertJournalEntries(journalRows, eventRows, invocation),
        );

  if (
    !includeRaw &&
    !rawInvocation?.completed_at &&
    isCacheableJournal(journalRows)
  ) {
    setCachedJournal(cacheKey, {
      createdAt: rawInvocation?.created_at,
      rows: journalRows,
      events: eventRows,
      entriesKey,
      entriesJson,
    });
  } else {
    deleteCachedJournal(cacheKey);
  }

  return new Response(
    journalResponseBody(
      {
        ...invocation,
        ...(vqueueSnapshot && { vqueueSnapshot }),
      } satisfies Omit<InvocationJournalV2Response, 'journal'>,
      entriesJson,
      journalRows.length >= (invocation.journal_size ?? 0),
      journalRows.at(0)?.version,
    ),
    {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    },
  );
}
