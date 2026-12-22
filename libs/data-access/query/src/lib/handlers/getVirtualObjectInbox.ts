import type { components } from '@restate/data-access-admin-api-spec';
import { isInvocationId, quoteSqlString, type QueryContext } from './shared.js';
import { queryVirtualObjectLock } from './getVirtualObjectLock.js';
import {
  columnAs,
  vqueueEntriesTable,
  vqueueEntryPartitionClause,
} from './vqueue.js';
import {
  addEntryDetailsToLock,
  entryDetailsContainLock,
  getVirtualObjectEntryDetails,
  isLockConsistent,
  lockEntryRows,
  mergeEntryDetails,
  virtualObjectSnapshotChangedResponse,
  type VirtualObjectEntryDetails,
  type VirtualObjectEntryRow,
} from './virtualObjectEntries.js';
import {
  ENTRY_NEXT_AT_BY_VIRTUAL_OBJECT,
  selectFromIndex,
} from './indexes/index.js';
import { usesIndexesV1 } from '../uiFeatures.js';

const INBOX_LIMIT = 25;
const INBOX_QUERY_LIMIT = INBOX_LIMIT + 1;
const SCOPED_VQUEUE_QUERY_LIMIT = 250;

type VirtualObjectInboxResponse =
  components['schemas']['VirtualObjectInboxResponse'];
type VirtualObjectLock = components['schemas']['VirtualObjectLockResponse'];
type VirtualObjectVqueueSummary =
  components['schemas']['VirtualObjectVqueueSummary'];
interface ReconciledInboxLockDetails {
  lock: VirtualObjectLock;
  entryDetails: VirtualObjectEntryDetails;
}

interface VirtualObjectIdentity {
  service: string;
  key: string;
  scope?: string;
}

interface ScopedVirtualObjectIdentity extends VirtualObjectIdentity {
  scope: string;
}

interface InboxResponseOptions {
  lock?: VirtualObjectLock;
  vqueues: VirtualObjectVqueueSummary[];
}

async function queryVirtualObjectInboxVqueues(
  context: QueryContext,
  service: string,
  key: string,
  scope?: string,
): Promise<VirtualObjectVqueueSummary[]> {
  const scopeClause =
    scope === undefined ? 'scope IS NULL' : `scope = ${quoteSqlString(scope)}`;
  const { rows } = await context.query(
    `SELECT id, limit_key, num_inbox
    FROM sys_vqueue_meta
    WHERE service_name = ${quoteSqlString(service)}
      AND lock_name = ${quoteSqlString(`${service}/${key}`)}
      AND ${scopeClause}
      AND num_inbox > 0`,
    'virtual-objects/inbox-count',
  );
  return (
    rows as { id: string; limit_key?: string; num_inbox: number | string }[]
  ).map((row) => ({
    id: row.id,
    ...(row.limit_key ? { limitKey: row.limit_key } : {}),
    numInbox: Number(row.num_inbox),
  }));
}

// Called when the request has no scope.
async function findSingleVqueueInboxEntries(
  context: QueryContext,
  service: string,
  key: string,
  scope?: string,
) {
  const scopeClause =
    scope === undefined ? 'scope IS NULL' : `scope = ${quoteSqlString(scope)}`;
  const queueResult = await context.query(
    `SELECT id
    FROM sys_vqueue_meta
    WHERE service_name = ${quoteSqlString(service)}
      AND lock_name = ${quoteSqlString(`${service}/${key}`)}
      AND ${scopeClause}
    LIMIT 1`,
    'virtual-objects/vqueue-id-lookup',
  );
  const queueId = queueResult.rows.at(0)?.['id'] as string | undefined;
  if (!queueId) return [];

  return findVqueueInboxEntriesById(context, queueId);
}

// Called after the single-VQueue metadata query returns an ID and for every
// VQueue inbox endpoint request.
async function findVqueueInboxEntriesById(
  context: QueryContext,
  vqueueId: string,
) {
  // Exact VQueue ID narrows the scan to its partition. With the inbox-stage
  // filter, the current storage iterator emits this VQueue's entries in
  // encoded queue order and LIMIT permits early termination.
  const entries = vqueueEntriesTable(context.features);
  const { rows } = await context.query(
    `SELECT
      ${columnAs(entries.queueId, 'vqueue_id')},
      entry_id AS id,
      entry_kind AS kind,
      stage,
      status,
      has_lock,
      ${columnAs(entries.runAt, 'run_at')},
      sequence_number,
      created_at,
      transitioned_at
    FROM ${entries.table}
    WHERE ${entries.queueId} = ${quoteSqlString(vqueueId)}
      AND stage = 'inbox'
    LIMIT ${INBOX_QUERY_LIMIT}`,
    'vqueues/inbox-entries',
  );
  return rows as VirtualObjectEntryRow[];
}

async function findScopedVirtualObjectInboxEntries(
  context: QueryContext,
  service: string,
  key: string,
  scope: string,
) {
  const entries = vqueueEntriesTable(context.features);
  const { rows } = await context.query(
    `SELECT
      ${columnAs(entries.queueId, 'vqueue_id', 'v')},
      v.entry_id AS id,
      v.entry_kind AS kind,
      v.stage,
      v.status,
      v.has_lock,
      ${columnAs(entries.runAt, 'run_at', 'v')},
      v.sequence_number,
      v.created_at,
      v.transitioned_at
    FROM ${entries.table} v
    WHERE v.${entries.queueId} IN (
      SELECT vm.id
      FROM sys_vqueue_meta vm
      WHERE vm.service_name = ${quoteSqlString(service)}
        AND vm.lock_name = ${quoteSqlString(`${service}/${key}`)}
        AND vm.scope = ${quoteSqlString(scope)}
        AND vm.num_inbox > 0
      LIMIT ${SCOPED_VQUEUE_QUERY_LIMIT}
    )
      AND v.stage = 'inbox'${vqueueEntryPartitionClause(context, key, scope)}
    ORDER BY v.has_lock DESC, v.${entries.runAt} ASC NULLS LAST, v.sequence_number ASC
    LIMIT ${INBOX_QUERY_LIMIT}`,
    'virtual-objects/scoped-inbox-entries',
  );
  return rows as VirtualObjectEntryRow[];
}

async function findIndexedVirtualObjectInboxEntries(
  context: QueryContext,
  service: string,
  key: string,
  scope?: string,
): Promise<VirtualObjectEntryRow[]> {
  const rows = await selectFromIndex(context, ENTRY_NEXT_AT_BY_VIRTUAL_OBJECT, {
    keys: { service_name: service, scope: scope ?? null, key, stage: 'inbox' },
    columns: ['entry_id', 'stage', 'next_at', 'seq'],
    sorted: true,
    limit: INBOX_QUERY_LIMIT,
    id: 'indexes/entries-next-at-by-virtual-object',
  });
  return rows.map((row) => ({
    id: row.entry_id,
    kind: isInvocationId(row.entry_id) ? 'invocation' : 'state-mutation',
    stage: row.stage,
    run_at: row.next_at,
    sequence_number: row.seq,
  }));
}

function isInitialLockConsistent(
  lock: VirtualObjectLock,
  entryDetails: VirtualObjectEntryDetails,
) {
  const { lockHolder: entryWithLock } = lock;
  if (entryWithLock) {
    return isLockConsistent(lock, entryDetails);
  }
  return !entryDetailsContainLock(entryDetails);
}

async function reconcileInboxLockDetails(
  context: QueryContext,
  virtualObjectIdentity: VirtualObjectIdentity,
  initialLock: VirtualObjectLock,
  entryDetails: VirtualObjectEntryDetails,
): Promise<ReconciledInboxLockDetails | undefined> {
  const lock = addEntryDetailsToLock(initialLock, entryDetails);
  if (isInitialLockConsistent(lock, entryDetails)) {
    return { lock, entryDetails };
  }

  const refreshedLock = await queryVirtualObjectLock(
    context,
    virtualObjectIdentity.service,
    virtualObjectIdentity.key,
    virtualObjectIdentity.scope,
  );
  const { lockHolder: refreshedLockEntry } = refreshedLock;
  if (!refreshedLockEntry) {
    return { lock: refreshedLock, entryDetails };
  }
  const refreshedLockDetails = await getVirtualObjectEntryDetails(
    context,
    lockEntryRows(refreshedLock),
  );
  const lockWithDetails = addEntryDetailsToLock(
    refreshedLock,
    refreshedLockDetails,
  );
  if (!isLockConsistent(lockWithDetails, refreshedLockDetails)) {
    return undefined;
  }
  return {
    lock: lockWithDetails,
    entryDetails: mergeEntryDetails(entryDetails, refreshedLockDetails),
  };
}

function visibleInboxEntry(
  entryRow: VirtualObjectEntryRow,
  entryDetails: VirtualObjectEntryDetails,
) {
  if (!entryRow.id) return undefined;
  const entry = entryDetails.entriesById.get(entryRow.id);
  if (!entry) return undefined;
  if (
    !entryDetails.vqueueEntryIds.has(entryRow.id) ||
    entry.stage !== 'inbox'
  ) {
    return undefined;
  }
  if (entry.kind === 'invocation' && !entry.invocation) return undefined;
  return entry;
}

function buildInboxResponse(
  foundEntries: VirtualObjectEntryRow[],
  entryDetails: VirtualObjectEntryDetails,
  { lock, vqueues }: InboxResponseOptions,
): VirtualObjectInboxResponse {
  const visibleEntries = foundEntries.flatMap((entryRow) => {
    const entry = visibleInboxEntry(entryRow, entryDetails);
    return entry ? [entry] : [];
  });
  const actualLockHolderId = lock?.lockHolder?.id;
  const lockHolderDetails = actualLockHolderId
    ? entryDetails.entriesById.get(actualLockHolderId)
    : undefined;
  const lockHolderIsInInbox = Boolean(
    actualLockHolderId &&
    (entryDetails.vqueueEntryIds.has(actualLockHolderId)
      ? lockHolderDetails?.stage === 'inbox'
      : foundEntries.some((entry) => entry.id === actualLockHolderId)),
  );
  const lockHolderId = actualLockHolderId;
  const rows = lockHolderId
    ? visibleEntries.filter((entry) => entry.id !== lockHolderId)
    : visibleEntries;
  const inboxCount = vqueues.reduce(
    (count, { numInbox }) => count + numInbox,
    0,
  );
  const candidateCount =
    foundEntries.length -
    (lockHolderId && foundEntries.some((entry) => entry.id === lockHolderId)
      ? 1
      : 0);

  return {
    rows: rows.slice(0, INBOX_LIMIT),
    vqueues,
    inboxCount: Math.max(0, inboxCount - (lockHolderIsInInbox ? 1 : 0)),
    limit: INBOX_LIMIT,
    truncated: candidateCount > INBOX_LIMIT,
  };
}

async function getInboxEntriesAndLockDetails(
  context: QueryContext,
  virtualObjectIdentity: VirtualObjectIdentity,
  foundEntries: VirtualObjectEntryRow[],
  initialLock: VirtualObjectLock,
  vqueues: VirtualObjectVqueueSummary[],
): Promise<Response> {
  const entryDetails = await getVirtualObjectEntryDetails(context, [
    ...foundEntries,
    ...lockEntryRows(initialLock),
  ]);
  const reconciledLockDetails = await reconcileInboxLockDetails(
    context,
    virtualObjectIdentity,
    initialLock,
    entryDetails,
  );
  return reconciledLockDetails
    ? Response.json(
        buildInboxResponse(foundEntries, reconciledLockDetails.entryDetails, {
          lock: reconciledLockDetails.lock,
          vqueues,
        }),
      )
    : virtualObjectSnapshotChangedResponse();
}

function hasConflictingLockEntry(
  entryDetails: VirtualObjectEntryDetails,
  lockHolderId?: string,
) {
  return [...entryDetails.entriesById].some(
    ([id, entry]) =>
      id !== lockHolderId &&
      entryDetails.vqueueEntryIds.has(id) &&
      entry.hasLock === true &&
      entry.stage !== 'finished',
  );
}

async function getScopedInboxEntriesAndLockDetails(
  context: QueryContext,
  virtualObjectIdentity: ScopedVirtualObjectIdentity,
  foundEntries: VirtualObjectEntryRow[],
  initialLock: VirtualObjectLock,
  vqueues: VirtualObjectVqueueSummary[],
) {
  const [initialEntryDetails, refreshedLock] = await Promise.all([
    getVirtualObjectEntryDetails(context, [
      ...foundEntries,
      ...lockEntryRows(initialLock),
    ]),
    queryVirtualObjectLock(
      context,
      virtualObjectIdentity.service,
      virtualObjectIdentity.key,
      virtualObjectIdentity.scope,
    ),
  ]);
  const { lockHolder: initialEntryWithLock } = initialLock;
  const { lockHolder: refreshedLockEntry } = refreshedLock;
  const lockEntryChanged = initialEntryWithLock?.id !== refreshedLockEntry?.id;
  let entryDetails = initialEntryDetails;
  if (refreshedLockEntry && lockEntryChanged) {
    entryDetails = mergeEntryDetails(
      entryDetails,
      await getVirtualObjectEntryDetails(context, lockEntryRows(refreshedLock)),
    );
  }
  const lock = addEntryDetailsToLock(refreshedLock, entryDetails);
  if (
    !isLockConsistent(lock, entryDetails) ||
    hasConflictingLockEntry(entryDetails, lock.lockHolder?.id)
  ) {
    return virtualObjectSnapshotChangedResponse();
  }

  return Response.json(
    buildInboxResponse(foundEntries, entryDetails, {
      lock,
      vqueues,
    }),
  );
}

async function findScopedInboxEntriesAndGetLockDetails(
  context: QueryContext,
  virtualObjectIdentity: ScopedVirtualObjectIdentity,
) {
  const [initialLock, foundEntries, vqueues] = await Promise.all([
    queryVirtualObjectLock(
      context,
      virtualObjectIdentity.service,
      virtualObjectIdentity.key,
      virtualObjectIdentity.scope,
    ),
    findScopedVirtualObjectInboxEntries(
      context,
      virtualObjectIdentity.service,
      virtualObjectIdentity.key,
      virtualObjectIdentity.scope,
    ),
    queryVirtualObjectInboxVqueues(
      context,
      virtualObjectIdentity.service,
      virtualObjectIdentity.key,
      virtualObjectIdentity.scope,
    ),
  ]);
  return getScopedInboxEntriesAndLockDetails(
    context,
    virtualObjectIdentity,
    foundEntries,
    initialLock,
    vqueues,
  );
}

async function findInboxEntriesAndGetLockDetails(
  context: QueryContext,
  virtualObjectIdentity: VirtualObjectIdentity,
  findEntries: () => Promise<VirtualObjectEntryRow[]>,
) {
  const [initialLock, foundEntries, vqueues] = await Promise.all([
    queryVirtualObjectLock(
      context,
      virtualObjectIdentity.service,
      virtualObjectIdentity.key,
      virtualObjectIdentity.scope,
    ),
    findEntries(),
    queryVirtualObjectInboxVqueues(
      context,
      virtualObjectIdentity.service,
      virtualObjectIdentity.key,
      virtualObjectIdentity.scope,
    ),
  ]);
  return getInboxEntriesAndLockDetails(
    context,
    virtualObjectIdentity,
    foundEntries,
    initialLock,
    vqueues,
  );
}

export async function getVirtualObjectInbox(
  this: QueryContext,
  service: string,
  key: string,
  scope?: string,
) {
  const virtualObjectIdentity = { service, key, scope };

  if (usesIndexesV1(this)) {
    return findInboxEntriesAndGetLockDetails(this, virtualObjectIdentity, () =>
      findIndexedVirtualObjectInboxEntries(this, service, key, scope),
    );
  }
  if (scope !== undefined) {
    return findScopedInboxEntriesAndGetLockDetails(this, {
      service,
      key,
      scope,
    });
  }
  return findInboxEntriesAndGetLockDetails(this, virtualObjectIdentity, () =>
    findSingleVqueueInboxEntries(this, service, key, scope),
  );
}
