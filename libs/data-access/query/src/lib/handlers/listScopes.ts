import type { components } from '@restate/data-access-admin-api-spec';
import { usesScopeStats } from '../uiFeatures.js';
import { SCOPE_STATS } from './indexes/index.js';
import { limitPage } from './limitPagination.js';
import type { QueryContext } from './shared.js';

type ListScopesResponse = components['schemas']['ListScopesResponse'];

const MAX_SCOPES = 1_000;

const STATS_SCOPES_QUERY = `SELECT scope, SUM(CASE WHEN stage IN ('inbox', 'running', 'suspended', 'paused') THEN num_entries ELSE 0 END) AS not_completed
FROM ${SCOPE_STATS.name}
WHERE kind = 'invocation'
GROUP BY scope
ORDER BY not_completed DESC, scope ASC
LIMIT ${MAX_SCOPES + 1}`;

const VQUEUE_SCOPES_QUERY = `SELECT scope, SUM(num_inbox) + SUM(num_running) + SUM(num_suspended) + SUM(num_paused) AS not_completed
FROM sys_vqueue_meta
WHERE scope IS NOT NULL
GROUP BY scope
ORDER BY not_completed DESC, scope ASC
LIMIT ${MAX_SCOPES + 1}`;

export async function listScopes(this: QueryContext) {
  const { rows } = await (usesScopeStats(this)
    ? this.query(STATS_SCOPES_QUERY, 'stats/scopes')
    : this.query(VQUEUE_SCOPES_QUERY, 'vqueues/scopes'));
  const page = limitPage(
    rows as { scope: string; not_completed: number | string | null }[],
    MAX_SCOPES,
  );
  const response: ListScopesResponse = {
    scopes: page.items.map(({ scope, not_completed }) => ({
      scope,
      notCompleted: Number(not_completed ?? 0),
    })),
    hasMore: page.hasMore,
  };
  return Response.json(response);
}
