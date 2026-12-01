import type { QueryContext } from '../../shared.js';
import { usesVqueueTargetColumns } from '../../../uiFeatures.js';
import { sqlStringList, VQUEUE_SERVICE_QUEUE_LIMIT } from '../shared.js';

type StatusRow = {
  service_name?: string;
  status?: string;
  count?: number | string;
};

/**
 * Returns VQueue-native inbox statuses for selected services. Entries that
 * name their service are filtered by it directly. Older servers bound metadata
 * queue IDs before probing entries, so their result is conservatively partial
 * because no second metadata scan is used to count the complete population.
 */
export async function queryInboxStatusBreakdownForServicesFromVqueues(
  context: QueryContext,
  {
    serviceNames,
  }: {
    serviceNames: string[];
  },
) {
  const services = sqlStringList(serviceNames);
  const filtersByEntryService = usesVqueueTargetColumns(context);
  const where = filtersByEntryService
    ? `WHERE v.stage = 'inbox'
        AND v.target_service_name IN (${services})`
    : `WHERE v.id IN (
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
        v.status,
        COUNT(1) AS count
      FROM sys_vqueues v
      ${where}
      GROUP BY v.status
    `.trim(),
    'invocations-v2/inbox-status-for-services',
  )) as { rows: StatusRow[] };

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
