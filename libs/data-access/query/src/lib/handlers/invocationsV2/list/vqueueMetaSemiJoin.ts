import type { QueryContext } from '../../shared.js';
import { VQUEUE_SERVICE_QUEUE_LIMIT } from '../shared.js';
import type { VqueueListPartialResult } from './types.js';

export function vqueueMetaSemiJoin(
  queueId: string,
  queuePredicates: string[],
  queueLimit?: number,
) {
  return `${queueId} IN (
        SELECT vm.id
        FROM sys_vqueue_meta vm
        WHERE ${queuePredicates.join('\n          AND ')}${queueLimit === undefined ? '' : `\n        LIMIT ${queueLimit}`}
      )`;
}

export async function vqueueMetaSemiJoinPartial(
  context: QueryContext,
  queuePredicates: string[],
): Promise<VqueueListPartialResult | undefined> {
  const { rows } = (await context.query(
    `
      SELECT
        COUNT(1) AS queue_count
      FROM (
        SELECT vm.id
        FROM sys_vqueue_meta vm
        WHERE ${queuePredicates.join('\n          AND ')}
        LIMIT ${VQUEUE_SERVICE_QUEUE_LIMIT + 1}
      ) limited_service_queues
    `.trim(),
    'invocations-v2/candidate-queue-count',
  )) as { rows: Array<{ queue_count?: number | string }> };
  return Number(rows[0]?.queue_count ?? 0) > VQUEUE_SERVICE_QUEUE_LIMIT
    ? { reason: 'vqueue-limit', queueLimit: VQUEUE_SERVICE_QUEUE_LIMIT }
    : undefined;
}
