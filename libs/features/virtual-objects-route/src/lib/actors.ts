import { useSqlQueries } from '@restate/data-access-admin-api-hooks';
import {
  type components,
  getInvocationStatusFromVqueue,
  type InvocationStatus,
} from '@restate/data-access-admin-api-spec';
import { useMemo, useState } from 'react';

type ServiceMetadata = components['schemas']['ServiceMetadata'];

export type ActorActivity =
  | 'running'
  | 'backing-off'
  | 'paused'
  | 'suspended'
  | 'queued'
  | 'idle';

export interface ActorKeyRow {
  id: string;
  service: string;
  key: string;
  size?: number;
  calls: number;
  lastAt?: string;
  createdAt?: string;
  activity: ActorActivity;
  activeHandler?: string;
  callStatus?: InvocationStatus;
  lastCallFailed?: boolean;
}

export const ACTIVITY_ORDER: ActorActivity[] = [
  'running',
  'backing-off',
  'paused',
  'suspended',
  'queued',
  'idle',
];

export type ActorSortColumn = 'lastCall' | 'created';

export interface ActorSort {
  column: ActorSortColumn;
  direction: 'ascending' | 'descending';
}

export interface ActorKeyFilter {
  operation: 'EQUALS' | 'CONTAINS';
  value: string;
}

export const ACTOR_PAGE_SIZE = 250;

export {
  actorKeyHref,
  actorsHref,
} from '@restate/features-virtual-object-instance';

export function getViewNames(service?: ServiceMetadata) {
  return new Set(
    service?.handlers
      .filter((handler) => handler.ty === 'Shared')
      .map((handler) => handler.name) ?? [],
  );
}

export function quoteSqlIdentifier(name: string) {
  return `"${name.replaceAll('"', '""')}"`;
}

function quoteSqlString(value: string) {
  return `'${value.replaceAll("'", "''")}'`;
}

export function useActorDatabaseSize(service: string, key: string) {
  const [result] = useSqlQueries(
    [
      service && key
        ? `SELECT sum(value_length) AS size FROM sys_object_state WHERE scope IS NULL AND service_name = ${quoteSqlString(service)} AND service_key = ${quoteSqlString(key)}`
        : '',
    ],
    { refetchOnMount: true, refetchOnWindowFocus: false, staleTime: 0 },
  );
  const row = rowsOf<{ size: number | null }>(result)[0];
  return {
    size: result?.isSuccess ? Number(row?.size ?? 0) : undefined,
    refetch: () => result?.refetch(),
  };
}

type QueueRow = {
  id: string;
  service_name: string;
  lock_name: string;
  num_inbox: number;
  num_running: number;
  num_suspended: number;
  num_paused: number;
  num_finished: number;
  last_enqueued_at?: string | null;
  created_at?: string | null;
};
type CountsRow = {
  total: number;
  running: number | null;
  paused: number | null;
  waiting: number | null;
  inbox: number | null;
};
type LiveRow = {
  service: string;
  key: string;
  handler: string;
  stage?: string;
  status?: string;
};
type LockRow = Pick<QueueRow, 'service_name' | 'lock_name'>;
type SizeRow = { service_name: string; service_key: string; size: number };
type OutcomeRow = {
  service: string;
  key: string;
  handler: string;
  result: string;
  at: string;
};
type Cursor = { at?: string; lockName: string };

const LOCK_HOLDER_STAGES = `stage IN ('running', 'suspended', 'paused')`;
const SORT_SQL_COLUMNS: Record<
  ActorSortColumn,
  'last_enqueued_at' | 'created_at'
> = {
  lastCall: 'last_enqueued_at',
  created: 'created_at',
};
const IS_IDLE_OF_LOCKS =
  'num_running = 0 AND num_paused = 0 AND num_suspended = 0';
const ACTIVITY_PREDICATES: Record<ActorActivity, string> = {
  running: 'num_running > 0',
  'backing-off': 'num_running = 0',
  paused: 'num_running = 0 AND num_paused > 0',
  suspended: 'num_running = 0 AND num_paused = 0 AND num_suspended > 0',
  queued: `${IS_IDLE_OF_LOCKS} AND num_inbox > 0`,
  idle: `${IS_IDLE_OF_LOCKS} AND num_inbox = 0`,
};
const MAX_RETRYING = 10_000;
const STORED_KEYS_LIMIT = 1_000;
const STORED_ROW_BUDGET = 100_000;

function rowId(service: string, key: string) {
  return JSON.stringify([service, key]);
}

function keyOf(row: LockRow) {
  return row.lock_name.slice(row.service_name.length + 1);
}

function likePattern(search: string) {
  const escaped = search
    .replaceAll('\\', '\\\\')
    .replaceAll('%', '\\%')
    .replaceAll('_', '\\_');
  return quoteSqlString(`%${escaped}%`);
}

function keyCondition(services: ServiceMetadata[], filter: ActorKeyFilter) {
  if (filter.operation === 'EQUALS') {
    return `lock_name IN (${lockNameList(services.map((service) => `${service.name}/${filter.value}`))})`;
  }
  return `SUBSTR(lock_name, STRPOS(lock_name, '/') + 1) ILIKE ${likePattern(filter.value)}`;
}

function matchesKeyFilters(key: string, filters: ActorKeyFilter[]) {
  return filters.every((filter) =>
    filter.operation === 'EQUALS'
      ? key === filter.value
      : key.toLowerCase().includes(filter.value.toLowerCase()),
  );
}

function baseWhere(services: ServiceMetadata[], keyFilters: ActorKeyFilter[]) {
  const names = services.map((service) => quoteSqlString(service.name));
  return [
    `service_name IN (${names.join(', ')})`,
    'scope IS NULL',
    'lock_name IS NOT NULL',
    ...keyFilters.map((filter) => keyCondition(services, filter)),
  ];
}

function orderBy(sort: ActorSort) {
  const direction = sort.direction === 'ascending' ? 'ASC' : 'DESC';
  return `${SORT_SQL_COLUMNS[sort.column]} ${direction} NULLS LAST, lock_name ASC`;
}

function afterCursor(sort: ActorSort, cursor: Cursor) {
  const column = SORT_SQL_COLUMNS[sort.column];
  const lockName = quoteSqlString(cursor.lockName);
  if (cursor.at === undefined) {
    return `(${column} IS NULL AND lock_name > ${lockName})`;
  }
  const after = sort.direction === 'ascending' ? '>' : '<';
  const at = quoteSqlString(cursor.at);
  return `(${column} ${after} ${at} OR (${column} = ${at} AND lock_name > ${lockName}) OR ${column} IS NULL)`;
}

function lockNameList(lockNames: string[]) {
  return lockNames.map(quoteSqlString).join(', ');
}

function pageQuery({
  services,
  keyFilters,
  now,
  sort,
  retrying,
  cursor,
}: {
  services: ServiceMetadata[];
  keyFilters: ActorKeyFilter[];
  now?: ActorActivity;
  sort: ActorSort;
  retrying: string[];
  cursor?: Cursor;
}) {
  if (!services.length || (now === 'backing-off' && !retrying.length)) {
    return '';
  }
  const where = baseWhere(services, keyFilters);
  if (now) {
    where.push(ACTIVITY_PREDICATES[now]);
  }
  if (now === 'backing-off') {
    where.push(`lock_name IN (${lockNameList(retrying)})`);
  }
  if (now === 'queued' && retrying.length) {
    where.push(`lock_name NOT IN (${lockNameList(retrying)})`);
  }
  if (cursor) {
    where.push(afterCursor(sort, cursor));
  }
  return `SELECT id, service_name, lock_name, num_inbox, num_running, num_suspended, num_paused, num_finished, last_enqueued_at, created_at FROM sys_vqueue_meta WHERE ${where.join(' AND ')} ORDER BY ${orderBy(sort)} LIMIT ${ACTOR_PAGE_SIZE + 1}`;
}

function storedKeysQueries(
  services: ServiceMetadata[],
  keyFilters: ActorKeyFilter[],
) {
  if (!services.length) {
    return ['', ''];
  }
  const names = services.map((service) => quoteSqlString(service.name));
  const exact = keyFilters.filter(({ operation }) => operation === 'EQUALS');
  const partial = keyFilters.filter(({ operation }) => operation !== 'EQUALS');
  const read = (conditions: string[]) =>
    `SELECT service_name, concat(service_name, '/', service_key) AS lock_name FROM sys_object_state WHERE ${[
      `service_name IN (${names.join(', ')})`,
      'scope IS NULL',
      ...conditions,
    ].join(' AND ')} LIMIT ${STORED_ROW_BUDGET}`;
  const exactKeys = exact.map(
    ({ value }) => `service_key = ${quoteSqlString(value)}`,
  );
  const typedKeys = partial.map(({ value }) => quoteSqlString(value));
  const bounded = read(exactKeys);
  const source = partial.length
    ? `SELECT * FROM (${bounded}) UNION ALL SELECT * FROM (${read([...exactKeys, `service_key IN (${typedKeys.join(', ')})`])})`
    : bounded;
  const where = [
    `stored.lock_name NOT IN (SELECT lock_name FROM sys_vqueue_meta WHERE ${baseWhere(services, exact).join(' AND ')})`,
    ...partial.map((filter) => keyCondition(services, filter)),
  ];
  return [
    `SELECT service_name, lock_name FROM (${source}) AS stored WHERE ${where.join(' AND ')} GROUP BY service_name, lock_name LIMIT ${STORED_KEYS_LIMIT + 1}`,
    `SELECT count(*) AS total FROM (${bounded})`,
  ];
}

function byService(rows: LockRow[]) {
  const keys = new Map<string, string[]>();
  for (const row of rows) {
    keys.set(row.service_name, [
      ...(keys.get(row.service_name) ?? []),
      keyOf(row),
    ]);
  }
  return Array.from(keys, ([service, serviceKeys]) => ({
    service: quoteSqlString(service),
    keys: serviceKeys.map(quoteSqlString).join(', '),
  }));
}

const DETAILS_PER_PAGE = 4;
const OUTCOME_ROW_BUDGET = 20_000;

function outcomeRows(rows: QueueRow[]) {
  let budget = OUTCOME_ROW_BUDGET;
  return rows.filter((row) => {
    const finished = Number(row.num_finished);
    const isIdle =
      Number(row.num_inbox) +
        Number(row.num_running) +
        Number(row.num_suspended) +
        Number(row.num_paused) ===
      0;
    if (!isIdle || !finished || finished > budget) return false;
    budget -= finished;
    return true;
  });
}

function keysClause(rows: LockRow[], serviceColumn: string, keyColumn: string) {
  const allKeys = [...new Set(rows.map(keyOf))].map(quoteSqlString).join(', ');
  return `scope IS NULL AND ${keyColumn} IN (${allKeys}) AND (${byService(rows)
    .map(
      ({ service, keys }) =>
        `(${serviceColumn} = ${service} AND ${keyColumn} IN (${keys}))`,
    )
    .join(' OR ')})`;
}

function queueIdList(rows: QueueRow[]) {
  return rows.map((row) => quoteSqlString(row.id)).join(', ');
}

function sizeQuery(rows: LockRow[]) {
  return rows.length
    ? `SELECT service_name, service_key, sum(value_length) AS size FROM sys_object_state WHERE ${keysClause(rows, 'service_name', 'service_key')} GROUP BY service_name, service_key`
    : '';
}

function pageDetailQueries(rows: QueueRow[], retrying: Set<string>) {
  if (!rows.length) {
    return ['', '', '', ''];
  }
  const idleRows = outcomeRows(rows);
  const queuedRows = rows.filter(
    (row) => activityOf(row, retrying) === 'queued',
  );
  return [
    `SELECT target_service_name AS service, target_service_key AS key, target_handler_name AS handler, stage, status FROM sys_vqueues WHERE ${LOCK_HOLDER_STAGES} AND id IN (${queueIdList(rows)})`,
    queuedRows.length
      ? `SELECT target_service_name AS service, target_service_key AS key, target_handler_name AS handler, stage, status FROM sys_vqueues WHERE stage = 'inbox' AND id IN (${queueIdList(queuedRows)}) GROUP BY target_service_name, target_service_key, target_handler_name, stage, status ORDER BY bool_or(has_lock) DESC, min(run_at), min(sequence_number)`
      : '',
    sizeQuery(rows),
    idleRows.length
      ? `SELECT target_service_name AS service, target_service_key AS key, target_handler_name AS handler, completion_result AS result, max(created_at) AS at FROM sys_invocation_status WHERE ${keysClause(idleRows, 'target_service_name', 'target_service_key')} AND completion_result IS NOT NULL GROUP BY target_service_name, target_service_key, target_handler_name, completion_result`
      : '',
  ];
}

function rowsOf<T>(result?: { data?: { rows?: unknown } }) {
  return (Array.isArray(result?.data?.rows) ? result.data.rows : []) as T[];
}

function sizesById(result?: { data?: { rows?: unknown } }) {
  return new Map(
    rowsOf<SizeRow>(result).map((row) => [
      rowId(row.service_name, row.service_key),
      Number(row.size),
    ]),
  );
}

function activityOf(queue: QueueRow, retrying: Set<string>) {
  if (Number(queue.num_running) > 0) return 'running';
  if (retrying.has(queue.lock_name)) return 'backing-off';
  if (Number(queue.num_paused) > 0) return 'paused';
  if (Number(queue.num_suspended) > 0) return 'suspended';
  if (Number(queue.num_inbox) > 0) return 'queued';
  return 'idle';
}

const CALL_STATUS_OF_ACTIVITY: Record<
  Exclude<ActorActivity, 'idle'>,
  InvocationStatus
> = {
  running: 'running',
  'backing-off': 'backing-off',
  paused: 'paused',
  suspended: 'suspended',
  queued: 'new',
};

const STAGE_OF_ACTIVITY: Partial<Record<ActorActivity, string>> = {
  running: 'running',
  paused: 'paused',
  suspended: 'suspended',
  queued: 'inbox',
};

export function useActorKeys({
  services,
  keyFilters,
  now,
  sort,
}: {
  services: ServiceMetadata[];
  keyFilters: ActorKeyFilter[];
  now?: ActorActivity;
  sort: ActorSort;
}) {
  const options = {
    refetchOnMount: true,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    staleTime: 0,
  };
  const names = services.map((service) => quoteSqlString(service.name));
  const retryingQuery = names.length
    ? `SELECT target_service_name AS service, target_service_key AS key, target_handler_name AS handler FROM sys_vqueues WHERE stage = 'inbox' AND status = 'backing-off' AND scope IS NULL AND target_service_name IN (${names.join(', ')}) LIMIT ${MAX_RETRYING}`
    : '';
  const countsQuery = names.length
    ? `SELECT count(*) AS total, sum(CASE WHEN ${ACTIVITY_PREDICATES.running} THEN 1 ELSE 0 END) AS running, sum(CASE WHEN ${ACTIVITY_PREDICATES.paused} THEN 1 ELSE 0 END) AS paused, sum(CASE WHEN ${ACTIVITY_PREDICATES.suspended} THEN 1 ELSE 0 END) AS waiting, sum(CASE WHEN ${ACTIVITY_PREDICATES.queued} THEN 1 ELSE 0 END) AS inbox FROM sys_vqueue_meta WHERE ${baseWhere(services, keyFilters).join(' AND ')}`
    : '';
  const [storedKeysQuery, storedRowsQuery] = storedKeysQueries(
    services,
    keyFilters,
  );
  const [retryingResult, countsResult, storedKeysResult, storedRowsResult] =
    useSqlQueries(
      [
        retryingQuery,
        countsQuery,
        storedKeysQuery ?? '',
        storedRowsQuery ?? '',
      ],
      options,
    );
  const retryingHandlers = useMemo(() => {
    const viewsByService = new Map(
      services.map((service) => [service.name, getViewNames(service)]),
    );
    return new Map(
      rowsOf<LiveRow>(retryingResult)
        .filter(
          (entry) =>
            !viewsByService.get(entry.service)?.has(entry.handler) &&
            matchesKeyFilters(entry.key, keyFilters),
        )
        .map((entry) => [`${entry.service}/${entry.key}`, entry.handler]),
    );
  }, [keyFilters, retryingResult, services]);
  const retrying = useMemo(
    () => Array.from(retryingHandlers.keys()).sort(),
    [retryingHandlers],
  );

  const filterSignature = JSON.stringify([
    names,
    keyFilters,
    now,
    sort,
    retrying,
  ]);
  const firstPaging = {
    signature: filterSignature,
    cursors: [undefined],
    storedPages: 1,
  };
  const [storedPaging, setPaging] = useState<{
    signature: string;
    cursors: (Cursor | undefined)[];
    storedPages: number;
  }>(firstPaging);
  const { cursors, storedPages } =
    storedPaging.signature === filterSignature ? storedPaging : firstPaging;
  const isRetryingReady =
    !retryingQuery || retryingResult?.isSuccess || retryingResult?.isError;
  const pageQueries = isRetryingReady
    ? cursors.map((cursor) =>
        pageQuery({ services, keyFilters, now, sort, retrying, cursor }),
      )
    : cursors.map(() => '');
  const pageResults = useSqlQueries(pageQueries, options);
  const pages = useMemo(
    () =>
      pageResults.map((result) =>
        rowsOf<QueueRow>(result).slice(0, ACTOR_PAGE_SIZE),
      ),
    [pageResults],
  );
  const detailQueries = useMemo(() => {
    const retryingSet = new Set(retrying);
    return pages.flatMap((page) => pageDetailQueries(page, retryingSet));
  }, [pages, retrying]);
  const detailResults = useSqlQueries(detailQueries, options);
  const lastPage = pageResults.at(-1);
  const isLastPageFailed = pageResults.length > 1 && Boolean(lastPage?.isError);
  const hasMoreQueues =
    (pageResults.length > 1 && Boolean(lastPage?.isPending)) ||
    isLastPageFailed ||
    rowsOf<QueueRow>(lastPage).length > ACTOR_PAGE_SIZE;

  const storedKeys = useMemo(
    () =>
      rowsOf<LockRow>(storedKeysResult)
        .slice(0, STORED_KEYS_LIMIT)
        .sort((a, b) => a.lock_name.localeCompare(b.lock_name)),
    [storedKeysResult],
  );
  const isStoredShown =
    (now === undefined || now === 'idle') &&
    !hasMoreQueues &&
    Boolean(lastPage?.isSuccess);
  const storedKeyPages = useMemo(
    () =>
      isStoredShown
        ? Array.from({ length: storedPages }, (_, index) =>
            storedKeys.slice(
              index * ACTOR_PAGE_SIZE,
              (index + 1) * ACTOR_PAGE_SIZE,
            ),
          ).filter((page) => page.length > 0)
        : [],
    [isStoredShown, storedKeys, storedPages],
  );
  const storedSizeQueries = useMemo(
    () => storedKeyPages.map(sizeQuery),
    [storedKeyPages],
  );
  const storedSizeResults = useSqlQueries(storedSizeQueries, options);
  const hasMoreStored =
    isStoredShown && storedKeys.length > storedPages * ACTOR_PAGE_SIZE;

  const keyPages = useMemo(() => {
    const viewsByService = new Map(
      services.map((service) => [service.name, getViewNames(service)]),
    );
    const retryingSet = new Set(retrying);
    const byId = new Map<string, ActorKeyRow>();
    const queuePages = pages.map((queues, index) => {
      const pageRows: ActorKeyRow[] = [];
      const [holders, queued, size, outcomes] = detailResults.slice(
        index * DETAILS_PER_PAGE,
        (index + 1) * DETAILS_PER_PAGE,
      );
      const liveRows = [
        ...rowsOf<LiveRow>(holders),
        ...rowsOf<LiveRow>(queued),
      ];
      const sizes = sizesById(size);
      const latest = new Map<string, OutcomeRow>();
      for (const outcome of rowsOf<OutcomeRow>(outcomes)) {
        if (viewsByService.get(outcome.service)?.has(outcome.handler)) {
          continue;
        }
        const id = rowId(outcome.service, outcome.key);
        const previous = latest.get(id);
        if (!previous || outcome.at > previous.at) {
          latest.set(id, outcome);
        }
      }
      for (const queue of queues) {
        const key = keyOf(queue);
        const id = rowId(queue.service_name, key);
        if (byId.has(id)) {
          continue;
        }
        const activity = activityOf(queue, retryingSet);
        const stage = STAGE_OF_ACTIVITY[activity];
        const active = stage
          ? liveRows.find(
              (entry) =>
                entry.service === queue.service_name &&
                entry.key === key &&
                entry.stage === stage,
            )
          : undefined;
        const row: ActorKeyRow = {
          id,
          service: queue.service_name,
          key,
          calls:
            Number(queue.num_inbox) +
            Number(queue.num_running) +
            Number(queue.num_suspended) +
            Number(queue.num_paused) +
            Number(queue.num_finished),
          lastAt: queue.last_enqueued_at ?? undefined,
          createdAt: queue.created_at ?? undefined,
          activity,
          activeHandler:
            active?.handler ?? retryingHandlers.get(queue.lock_name),
          callStatus:
            activity === 'idle'
              ? undefined
              : ((active && getInvocationStatusFromVqueue(active)) ??
                CALL_STATUS_OF_ACTIVITY[activity]),
          size: sizes.get(id),
          lastCallFailed:
            activity === 'idle' && latest.get(id)?.result === 'failure',
        };
        byId.set(id, row);
        pageRows.push(row);
      }
      return {
        rows: pageRows,
        limit: ACTOR_PAGE_SIZE,
        fetchedAt: pageResults[index]?.dataUpdatedAt,
      };
    });
    const [firstStored = [], ...otherStored] = storedKeyPages.map(
      (locks, index) => {
        const sizes = sizesById(storedSizeResults[index]);
        return locks.flatMap((lock): ActorKeyRow[] => {
          const key = keyOf(lock);
          const id = rowId(lock.service_name, key);
          return byId.has(id)
            ? []
            : [
                {
                  id,
                  service: lock.service_name,
                  key,
                  calls: 0,
                  activity: 'idle',
                  size: sizes.get(id),
                },
              ];
        });
      },
    );
    return [
      ...queuePages.map((page, index) =>
        index === queuePages.length - 1
          ? { ...page, rows: [...page.rows, ...firstStored] }
          : page,
      ),
      ...otherStored.map((rows) => ({
        rows,
        limit: ACTOR_PAGE_SIZE,
        fetchedAt: storedKeysResult?.dataUpdatedAt,
      })),
    ];
  }, [
    detailResults,
    pageResults,
    pages,
    retrying,
    retryingHandlers,
    services,
    storedKeyPages,
    storedKeysResult?.dataUpdatedAt,
    storedSizeResults,
  ]);
  const rows = useMemo(() => keyPages.flatMap((page) => page.rows), [keyPages]);

  const counts = useMemo(() => {
    const row = rowsOf<CountsRow>(countsResult)[0];
    if (!row) {
      return undefined;
    }
    const total = Number(row.total) + storedKeys.length;
    const running = Number(row.running ?? 0);
    const paused = Number(row.paused ?? 0);
    const waiting = Number(row.waiting ?? 0);
    const inbox = Number(row.inbox ?? 0);
    const retryingCount = Math.min(retrying.length, inbox);
    const value: Record<ActorActivity, number> = {
      running,
      'backing-off': retryingCount,
      paused,
      suspended: waiting,
      queued: inbox - retryingCount,
      idle: Math.max(total - running - paused - waiting - inbox, 0),
    };
    return { total, byActivity: value };
  }, [countsResult, retrying.length, storedKeys.length]);

  const loadMore = () => {
    if (isLastPageFailed) {
      if (!lastPage?.isFetching) {
        lastPage?.refetch();
      }
      return;
    }
    if (hasMoreStored) {
      setPaging({
        signature: filterSignature,
        cursors,
        storedPages: storedPages + 1,
      });
      return;
    }
    const last = pages.at(-1)?.at(-1);
    if (
      !last ||
      lastPage?.isFetching ||
      rowsOf<QueueRow>(lastPage).length <= ACTOR_PAGE_SIZE
    ) {
      return;
    }
    setPaging({
      signature: filterSignature,
      cursors: [
        ...cursors,
        {
          at: last[SORT_SQL_COLUMNS[sort.column]] ?? undefined,
          lockName: last.lock_name,
        },
      ],
      storedPages,
    });
  };

  const storedError =
    storedKeysResult?.error ?? storedRowsResult?.error ?? null;
  const isStoredPending =
    Boolean(storedKeysQuery) &&
    Boolean(storedKeysResult?.isPending || storedRowsResult?.isPending);
  const isStoredPartial =
    Boolean(storedError) ||
    rowsOf<LockRow>(storedKeysResult).length > STORED_KEYS_LIMIT ||
    Number(rowsOf<{ total: number }>(storedRowsResult)[0]?.total ?? 0) >=
      STORED_ROW_BUDGET;
  const all = [
    retryingResult,
    countsResult,
    storedKeysResult,
    storedRowsResult,
    ...pageResults,
    ...detailResults,
    ...storedSizeResults,
  ];
  const firstPage = pageResults[0];
  const isWaitingForStored = isStoredShown && !rows.length;
  return {
    rows,
    pages: keyPages,
    counts,
    hasMore: hasMoreQueues || hasMoreStored,
    isIdlePartial: isStoredPartial,
    isIdlePending: isStoredPending,
    idleError: storedError,
    loadMore,
    isLoadingMore: pageResults.length > 1 && Boolean(lastPage?.isPending),
    isFetchingPage: pageResults.some((result) => result.isFetching),
    loadMoreError: isLastPageFailed ? (lastPage?.error ?? null) : null,
    isPending:
      Boolean(names.length) &&
      (!isRetryingReady ||
        Boolean(firstPage?.isPending && pageQueries[0]) ||
        (isWaitingForStored && isStoredPending)),
    isCountsPending: Boolean(countsQuery) && Boolean(countsResult?.isPending),
    isFetching: all.some((result) => result?.isFetching),
    error:
      retryingResult?.error ??
      countsResult?.error ??
      pageResults.find((result) => result.error)?.error ??
      (isWaitingForStored ? storedError : null),
    dataUpdatedAt: Math.max(
      0,
      ...all.map((result) => result?.dataUpdatedAt ?? 0),
    ),
    refetch: () => {
      setPaging(firstPaging);
      return Promise.all(
        [
          { result: retryingResult, query: retryingQuery },
          { result: countsResult, query: countsQuery },
          { result: storedKeysResult, query: storedKeysQuery },
          { result: storedRowsResult, query: storedRowsQuery },
          { result: storedSizeResults[0], query: storedSizeQueries[0] },
          { result: firstPage, query: pageQueries[0] },
          ...detailResults
            .slice(0, DETAILS_PER_PAGE)
            .map((result, index) => ({ result, query: detailQueries[index] })),
        ]
          .filter(({ query }) => query)
          .map(({ result }) => result?.refetch()),
      );
    },
  };
}
