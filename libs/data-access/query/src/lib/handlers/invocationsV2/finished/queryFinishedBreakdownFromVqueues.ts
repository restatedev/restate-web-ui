import type { QueryContext } from '../../shared.js';
import { vqueueEntriesTable } from '../../vqueue.js';
import { usesVqueueTargetColumns } from '../../../uiFeatures.js';
import { semiJoinReadMode } from '../list/semiJoinReadMode.js';
import { scopeEntriesClause } from '../scopeEntriesClause.js';
import { sqlString } from '../shared.js';
import {
  buildOutcomes,
  countRows,
  type ResolvedFinishedMode,
} from './shared.js';

/** Returns an exact or bounded finished-outcome breakdown from VQueues. */
export async function queryFinishedBreakdownFromVqueues(
  context: QueryContext,
  {
    mode: requestedMode,
    startTime,
    endTime,
    scope,
  }: {
    mode: ResolvedFinishedMode;
    startTime?: string;
    endTime?: string;
    scope?: string;
  },
): Promise<Response> {
  const entries = vqueueEntriesTable(context.features);
  const { table } = entries;
  const mode = semiJoinReadMode(context, requestedMode, scope);
  const clauses = [
    scope
      ? scopeEntriesClause(context, scope, entries, 'num_finished')
      : undefined,
    startTime ? `transitioned_at >= ${sqlString(startTime)}` : undefined,
    endTime ? `transitioned_at < ${sqlString(endTime)}` : undefined,
  ].filter((clause): clause is string => clause !== undefined);
  let query: string;
  if (mode.type === 'sampled') {
    query = `
      SELECT
        sampled_finished.status,
        COUNT(1) AS count
      FROM (
        SELECT status
        FROM ${table}
        WHERE stage = 'finished'${clauses
          .map((clause) => `\n          AND ${clause}`)
          .join('')}
        LIMIT ${mode.sampleSize}
      ) sampled_finished
      GROUP BY sampled_finished.status
    `.trim();
  } else {
    query = `
      SELECT
        status,
        COUNT(1) AS count
      FROM ${table}
      WHERE stage = 'finished'${clauses
        .map((clause) => `\n        AND ${clause}`)
        .join('')}
      GROUP BY status
    `.trim();
  }

  const { rows } = await context.query(
    query,
    'invocations-v2/finished-breakdown-from-vqueues',
  );
  const scannedCount = countRows(rows);

  return Response.json({
    mode: mode.type,
    isPartial:
      mode.type === 'sampled'
        ? scannedCount >= mode.sampleSize
        : Boolean(scope) && !usesVqueueTargetColumns(context),
    scannedCount,
    outcomes: buildOutcomes(rows),
  });
}
