import type {
  components,
  VqueueEntryStage,
} from '@restate/data-access-admin-api-spec';
import { quoteSqlString, type QueryContext } from './shared.js';
import { columnAs, vqueueEntriesTable } from './vqueue.js';
import {
  getVirtualObjectEntryDetails,
  type VirtualObjectEntryRow,
} from './virtualObjectEntries.js';

const ENTRY_LIMIT = 25;
const ENTRY_QUERY_LIMIT = ENTRY_LIMIT + 1;

const VQUEUE_ENTRY_STAGES = [
  'inbox',
  'running',
  'suspended',
  'paused',
  'finished',
] as const satisfies readonly VqueueEntryStage[];

type VqueueEntriesResponse = components['schemas']['VqueueEntriesResponse'];

export function isVqueueEntryStage(
  value: string | null,
): value is VqueueEntryStage {
  return VQUEUE_ENTRY_STAGES.some((stage) => stage === value);
}

export async function getVqueueEntries(
  this: QueryContext,
  vqueueId: string,
  stage: VqueueEntryStage,
) {
  const entries = vqueueEntriesTable(this.features);
  const { rows } = await this.query(
    `SELECT
      ${columnAs(entries.queueId, 'vqueue_id')},
      entry_id AS id,
      entry_kind AS kind,
      stage,
      status,
      has_lock,
      sequence_number,
      created_at,
      transitioned_at,
      first_runnable_at,
      first_attempt_at,
      latest_attempt_at,
      num_attempts,
      num_errors,
      num_pauses,
      num_suspensions,
      num_yields,
      deployment
    FROM ${entries.table}
    WHERE ${entries.queueId} = ${quoteSqlString(vqueueId)}
      AND stage = ${quoteSqlString(stage)}
    LIMIT ${ENTRY_QUERY_LIMIT}`,
    'vqueues/stage-entries',
  );
  const foundEntries = rows as VirtualObjectEntryRow[];
  const entryDetails = await getVirtualObjectEntryDetails(
    this,
    foundEntries,
    'all',
    true,
  );
  const hydratedEntries = foundEntries.flatMap((row) => {
    const entry = row.id ? entryDetails.entriesById.get(row.id) : undefined;
    if (!entry || entry.stage !== stage) return [];
    const { runAt, ...entryWithoutRunAt } = entry;
    return [
      {
        ...entryWithoutRunAt,
        ...(runAt ? { nextAt: runAt } : {}),
      },
    ];
  });
  const response: VqueueEntriesResponse = {
    stage,
    rows: hydratedEntries.slice(0, ENTRY_LIMIT),
    limit: ENTRY_LIMIT,
    truncated: foundEntries.length > ENTRY_LIMIT,
  };
  return Response.json(response);
}
