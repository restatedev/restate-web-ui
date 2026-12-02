import type { QueryContext } from '../../shared.js';
import { vqueueEntriesTable } from '../../vqueue.js';
import { usesVqueueTargetColumns } from '../../../uiFeatures.js';
import {
  sqlString,
  sqlStringList,
  VQUEUE_SERVICE_QUEUE_LIMIT,
} from '../shared.js';

type DueRow = {
  service_name?: string;
  total?: number | string;
  due?: number | string;
  not_due?: number | string;
};

/**
 * Returns first-runnable due state for selected services. Entries that name
 * their service are filtered by it directly. Older servers bound metadata
 * queue IDs before probing entries, so their result is conservatively partial
 * because no second metadata scan is used to count the complete population.
 */
export async function queryInboxDueBreakdownForServicesFromVqueues(
  context: QueryContext,
  {
    serviceNames,
    asOf,
  }: {
    serviceNames: string[];
    asOf: string;
  },
) {
  const services = sqlStringList(serviceNames);
  const entries = vqueueEntriesTable(context.features);
  const filtersByEntryService = usesVqueueTargetColumns(context);
  const where = filtersByEntryService
    ? `WHERE v.stage = 'inbox'
        AND v.target_service_name IN (${services})`
    : `WHERE v.${entries.queueId} IN (
        SELECT vm.id
        FROM sys_vqueue_meta vm
        WHERE vm.service_name IN (${services})
          AND vm.num_inbox > 0
        LIMIT ${VQUEUE_SERVICE_QUEUE_LIMIT}
      )
        AND v.stage = 'inbox'`;
  const result = (await context.query(
    `
      SELECT
        COUNT(1) AS total,
        SUM(
          CASE
            WHEN v.first_runnable_at <= ${sqlString(asOf)} THEN 1
            ELSE 0
          END
        ) AS due,
        SUM(
          CASE
            WHEN v.first_runnable_at <= ${sqlString(asOf)} THEN 0
            ELSE 1
          END
        ) AS not_due
      FROM ${entries.table} v
      ${where}
    `.trim(),
    'invocations-v2/inbox-due-for-services',
  )) as { rows: DueRow[] };

  return {
    rows: result.rows,
    ...(!filtersByEntryService && {
      partial: {
        reason: 'vqueue-limit' as const,
        queueLimit: VQUEUE_SERVICE_QUEUE_LIMIT,
      },
    }),
  };
}
