import type { QueryContext } from '../../shared.js';
import { vqueueEntriesTable } from '../../vqueue.js';
import type { ResolvedInvocationModeV2 } from '../shared.js';

/**
 * Returns exact overall inbox counts grouped only by raw VQueue status. It does
 * not calculate first-runnable due state or join metadata.
 */
export function queryOverallInboxStatusBreakdownFromVqueues(
  context: QueryContext,
  mode: ResolvedInvocationModeV2,
) {
  const { table } = vqueueEntriesTable(context.features);
  if (mode.type === 'sampled') {
    return context.query(
      `
        SELECT
          sampled_inbox.status,
          COUNT(1) AS count
        FROM (
          SELECT
            v.status
          FROM ${table} v
          WHERE v.stage = 'inbox'
          LIMIT ${mode.sampleSize}
        ) sampled_inbox
        GROUP BY sampled_inbox.status
      `.trim(),
      'invocations-v2/inbox-status-from-vqueues',
    );
  }
  return context.query(
    `
      SELECT
        v.status,
        COUNT(1) AS count
      FROM ${table} v
      WHERE v.stage = 'inbox'
      GROUP BY v.status
    `.trim(),
    'invocations-v2/inbox-status-from-vqueues',
  );
}
