import { usesVqueueTargetColumns } from '../../uiFeatures.js';
import { quoteSqlString, type QueryContext } from '../shared.js';
import type { VqueueEntriesTable } from '../vqueue.js';
import { VQUEUE_SERVICE_QUEUE_LIMIT } from './shared.js';

export function scopeEntriesClause(
  context: QueryContext,
  scope: string,
  entries: VqueueEntriesTable,
  counter: 'num_inbox' | 'num_finished',
) {
  return usesVqueueTargetColumns(context)
    ? `scope = ${quoteSqlString(scope)}`
    : `${entries.queueId} IN (SELECT id FROM sys_vqueue_meta WHERE scope = ${quoteSqlString(scope)} AND ${counter} > 0 LIMIT ${VQUEUE_SERVICE_QUEUE_LIMIT})`;
}
