import type { QueryContext } from '../../shared.js';
import { vqueueEntriesTable } from '../../vqueue.js';
import { sqlString } from '../shared.js';

/**
 * Returns the exact overall due/not-due inbox counts from the positive VQueue
 * inbox stage. This dominant request does not join or group by status.
 */
export function queryOverallInboxDueBreakdownFromVqueues(
  context: QueryContext,
  asOf: string,
) {
  return context.query(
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
      FROM ${vqueueEntriesTable(context.features).table} v
      WHERE v.stage = 'inbox'
    `.trim(),
    'invocations-v2/inbox-due-from-vqueues',
  );
}
