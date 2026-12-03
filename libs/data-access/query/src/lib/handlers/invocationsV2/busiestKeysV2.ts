import type { components } from '@restate/data-access-admin-api-spec';
import type { QueryContext } from '../shared.js';

type BusiestKey = components['schemas']['BusiestKeyV2'];

type TargetRow = {
  scope?: unknown;
  service_name?: unknown;
  service_key?: unknown;
  num_actions?: unknown;
  partition_action_share?: unknown;
};

const KEYS = 6;

function stringValue(value: unknown): string | undefined {
  return value === null || value === undefined || value === ''
    ? undefined
    : String(value);
}

export async function busiestKeysV2(this: QueryContext): Promise<Response> {
  const startedAt = Date.now();
  const { rows } = (await this.query(
    `
      SELECT
        scope,
        service_name,
        service_key,
        num_actions,
        partition_action_share
      FROM sys_most_active_targets
      ORDER BY num_actions DESC
      LIMIT ${KEYS}
    `.trim(),
    'invocations-v2/busiest-keys',
  )) as { rows: TargetRow[] };
  const queryDurationMs = Date.now() - startedAt;
  const keys = rows.flatMap((row): BusiestKey[] => {
    const service = stringValue(row.service_name);
    const actions = Number(row.num_actions);
    if (!service || !Number.isFinite(actions) || actions <= 0) return [];
    const key = stringValue(row.service_key);
    const scope = stringValue(row.scope);
    const share = Number(row.partition_action_share);
    return [
      {
        service,
        ...(key && { key }),
        ...(scope && { scope }),
        actions,
        partitionShare: Number.isFinite(share) ? share : 0,
      },
    ];
  });

  return Response.json({ keys, queryDurationMs });
}
