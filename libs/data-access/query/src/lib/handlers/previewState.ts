import type { components } from '@restate/data-access-admin-api-spec';
import { hexToBase64 } from '@restate/util-binary';
import type { QueryContext } from './shared.js';
import {
  stateObjectsCondition,
  virtualObjectIdentityId,
  type VirtualObjectIdentity,
} from './virtualObjectInstances.js';

type StatePreview = components['schemas']['StatePreview'];

const PREVIEW_KEYS = 4;
const PREVIEW_VALUE_SIZE_LIMIT = 2 * 1024;
const PREVIEW_ENTRIES_LIMIT = 50_000;

export async function previewState(
  this: QueryContext,
  { objects }: { objects: VirtualObjectIdentity[] },
) {
  if (objects.length === 0) {
    return Response.json({ objects: [], truncated: false });
  }
  const groups = [
    objects.filter(({ scope }) => scope === undefined),
    objects.filter(({ scope }) => scope !== undefined),
  ].filter((group) => group.length > 0);
  const results = await Promise.all(
    groups.map((group) =>
      this.query(
        `SELECT service_name, service_key, scope, key, value_length, value, num_keys, total_length
    FROM (
      SELECT
        *,
        ROW_NUMBER() OVER (PARTITION BY service_name, service_key, scope ORDER BY value_length, key) AS position,
        COUNT(*) OVER (PARTITION BY service_name, service_key, scope) AS num_keys,
        SUM(value_length) OVER (PARTITION BY service_name, service_key, scope) AS total_length
      FROM (
        SELECT service_name, service_key, scope, key, value_length,
          CASE WHEN value_length <= ${PREVIEW_VALUE_SIZE_LIMIT} THEN value END AS value
        FROM state
        WHERE ${stateObjectsCondition(group)}
        LIMIT ${PREVIEW_ENTRIES_LIMIT}
      )
    )
    WHERE position <= ${PREVIEW_KEYS}`,
        'state/previews',
      ),
    ),
  );
  const rows = results.flatMap((result) => result.rows);

  const previews = new Map<string, StatePreview>();
  for (const row of rows) {
    const identity = {
      service: String(row.service_name),
      key: String(row.service_key),
      ...(row.scope != null ? { scope: String(row.scope) } : {}),
    };
    const id = virtualObjectIdentityId(identity);
    const preview = previews.get(id) ?? {
      ...identity,
      numKeys: Number(row.num_keys),
      size: Number(row.total_length),
      entries: [],
    };
    const value =
      row.value == null ? undefined : hexToBase64(String(row.value));
    preview.entries.push({
      name: String(row.key),
      size: Number(row.value_length ?? 0),
      ...(value !== undefined ? { value } : {}),
    });
    previews.set(id, preview);
  }
  const numEntries = Array.from(previews.values()).reduce(
    (total, { numKeys }) => total + numKeys,
    0,
  );
  return Response.json({
    objects: Array.from(previews.values()),
    truncated: numEntries >= PREVIEW_ENTRIES_LIMIT,
  });
}
