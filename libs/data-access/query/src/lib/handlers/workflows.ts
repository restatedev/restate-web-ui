import type {
  RawInvocation,
  Service,
  components,
} from '@restate/data-access-admin-api-spec';
import { convertInvocationV2, durationBetween } from '../convertInvocation.js';
import { VQUEUES_DISABLED_FEATURE } from '../uiFeatures.js';
import { fetchVqueueStatuses } from './vqueue.js';
import {
  SYS_INVOCATION_LIST_SELECT_COLUMNS,
  quoteSqlString,
  targetServiceKeyClause,
  type QueryContext,
} from './shared.js';
import {
  parseStructuredStringFilters,
  structuredStringFilterConditions,
} from './structuredStringFilters.js';
import { parseStateFilters } from './stateFilters.js';
import { requiresVqueueStatuses } from './invocationsV2/list/createQueryPlanFromSysInvocationStatus.js';
import { readInvocationListV2 } from './invocationsV2/listInvocationsV2.js';
import { INVOCATIONS_V2_LIMIT } from './invocationsV2/shared.js';
import { quotedList } from './virtualObjectInstances.js';

const RECENT_INVOCATION_LIMIT = 50;
const RECENT_INVOCATION_QUERY_LIMIT = RECENT_INVOCATION_LIMIT + 1;
const EMPTY_PAGE_READ_LIMIT = 5;

export type ListWorkflowRunsArgs =
  components['schemas']['ListWorkflowRunsRequest'];
type InvocationV2 = components['schemas']['InvocationV2'];
type ListWorkflowRunsResponse =
  components['schemas']['ListWorkflowRunsResponse'];
type WorkflowRunDetailsResponse =
  components['schemas']['WorkflowRunDetailsResponse'];
type WorkflowRunStatsResponse =
  components['schemas']['WorkflowRunStatsResponse'];

interface WorkflowHandlers {
  run: string;
}

function notFound(message: string) {
  return Response.json({ message }, { status: 404 });
}

async function getWorkflowHandlers(
  context: QueryContext,
  service: string,
): Promise<WorkflowHandlers | undefined> {
  const serviceMetadata = await context.adminApi<Service>(
    `/services/${encodeURIComponent(service)}`,
  );
  return workflowHandlers(serviceMetadata);
}

function workflowHandlers(
  serviceMetadata: Service,
): WorkflowHandlers | undefined {
  if (serviceMetadata.ty !== 'Workflow') return undefined;
  const run = serviceMetadata.handlers.find(
    (handler) => handler.ty === 'Workflow',
  )?.name;
  if (!run) return undefined;
  return { run };
}

function workflowScopeClause(scope?: string, column = 'scope') {
  return scope === undefined
    ? `\n      AND ${column} IS NULL`
    : `\n      AND ${column} = ${quoteSqlString(scope)}`;
}

async function findWorkflowRunInvocationId(
  context: QueryContext,
  service: string,
  workflowId: string,
  runHandler: string,
  scope?: string,
) {
  const scopeClause = workflowScopeClause(scope);
  const { rows } = await context.query(
    `SELECT id
    FROM sys_invocation_status
    WHERE target_service_name = ${quoteSqlString(service)}
      AND target_service_ty = 'workflow'
      AND ${targetServiceKeyClause(workflowId)}
      AND target_handler_name = ${quoteSqlString(runHandler)}${scopeClause}
    LIMIT 1`,
    'workflows/run-invocation-lookup',
  );
  const invocationId = rows.at(0)?.['id'];
  return invocationId == null ? undefined : String(invocationId);
}

async function hydrateInvocations(
  context: QueryContext,
  ids: string[],
  requestTime: string,
): Promise<Map<string, InvocationV2>> {
  const uniqueIds = [...new Set(ids.filter(Boolean))];
  if (uniqueIds.length === 0) return new Map<string, InvocationV2>();
  const [invocationResult, vqueueStatuses] = await Promise.all([
    context.query(
      `SELECT ${SYS_INVOCATION_LIST_SELECT_COLUMNS.join(', ')}
    FROM sys_invocation
    WHERE id IN (${uniqueIds.map(quoteSqlString).join(', ')})`,
      'invocations/by-ids',
    ),
    fetchVqueueStatuses(context, uniqueIds),
  ]);
  const invocationById = new Map(
    (invocationResult.rows as RawInvocation[]).map((row) => [row.id, row]),
  );
  return new Map(
    uniqueIds.flatMap((id) => {
      const invocation = invocationById.get(id);
      return invocation
        ? [
            [
              id,
              convertInvocationV2(
                invocation,
                vqueueStatuses.get(id),
                requestTime,
              ),
            ] as const,
          ]
        : [];
    }),
  );
}

async function getRunHandlers(context: QueryContext, services: string[]) {
  const handlers = new Map<string, string>();
  const [first] = services;
  if (!first) return handlers;
  if (services.length === 1) {
    const workflow = await getWorkflowHandlers(context, first);
    if (workflow) handlers.set(first, workflow.run);
    return handlers;
  }
  const catalog =
    await context.adminApi<components['schemas']['ListServicesResponse']>(
      '/services',
    );
  const selected = new Set(services);
  for (const service of catalog.services) {
    if (!selected.has(service.name)) continue;
    const workflow = workflowHandlers(service);
    if (workflow) handlers.set(service.name, workflow.run);
  }
  return handlers;
}

function runsWithState(services: string[], stateConditions: string[]) {
  const matchesEvery =
    stateConditions.length > 1
      ? `
        GROUP BY service_name, service_key, scope
        HAVING ${stateConditions.map((condition) => `BOOL_OR(${condition})`).join(' AND ')}`
      : '';
  return `(
        SELECT service_name, service_key, scope
        FROM state
        WHERE service_name IN (${quotedList(services)})
          AND (${stateConditions.map((condition) => `(${condition})`).join(' OR ')})${matchesEvery}
      ) st
      JOIN sys_invocation_status ss
        ON ss.target_service_name = st.service_name
        AND ss.target_service_key = st.service_key
        AND ss.scope IS NOT DISTINCT FROM st.scope`;
}

export async function listWorkflowRuns(
  this: QueryContext,
  {
    services,
    statuses,
    order = 'DESC',
    filters,
    stateFilters,
    after,
  }: ListWorkflowRunsArgs,
) {
  const parsedFilters = parseStructuredStringFilters(filters, ['id', 'scope']);
  if (parsedFilters.error) {
    return new Response(parsedFilters.error, { status: 400 });
  }
  const { stateConditions, error: stateFilterError } =
    parseStateFilters(stateFilters);
  if (stateFilterError) {
    return new Response(stateFilterError, { status: 400 });
  }
  const runHandlers = await getRunHandlers(this, services);
  if (runHandlers.size === 0) {
    return Response.json({
      rows: [],
      limit: INVOCATIONS_V2_LIMIT,
    } satisfies ListWorkflowRunsResponse);
  }

  const workflows = Array.from(runHandlers.keys());
  const conditions = structuredStringFilterConditions(parsedFilters.filters, {
    id: 'ss.target_service_key',
    scope: 'ss.scope',
  });
  const needsVqueueStatus = requiresVqueueStatuses(statuses, this.features);
  let useInvocationStatus =
    conditions.length + stateConditions.length > 0 ||
    this.features.has(VQUEUES_DISABLED_FEATURE);
  const readList = (cursor: ListWorkflowRunsArgs['after']) =>
    readInvocationListV2(
      this,
      {
        filters: [
          {
            field: 'target_service_name',
            type: 'STRING_LIST',
            operation: 'IN',
            value: workflows,
          },
          ...(!useInvocationStatus && needsVqueueStatus
            ? []
            : [
                {
                  field: 'target_handler_name' as const,
                  type: 'STRING_LIST' as const,
                  operation: 'IN' as const,
                  value: Array.from(new Set(runHandlers.values())),
                },
              ]),
          ...(statuses
            ? [
                {
                  field: 'status' as const,
                  type: 'STRING_LIST' as const,
                  operation: 'IN' as const,
                  value: statuses,
                },
              ]
            : []),
        ],
        sort: { field: 'created_at', order },
        after: cursor,
      },
      useInvocationStatus
        ? {
            conditions,
            ...(stateConditions.length > 0
              ? { from: runsWithState(workflows, stateConditions) }
              : {}),
          }
        : undefined,
    );
  const readPage = async (cursor: ListWorkflowRunsArgs['after']) => {
    let list = await readList(cursor);
    if (!('error' in list) && list.partial?.reason === 'vqueue-limit') {
      useInvocationStatus = true;
      list = await readList(cursor);
    }
    if ('error' in list) return list;
    const changed = new Set(list.statusChangedInvocationIds);
    return {
      limit: list.limit,
      next: list.next,
      rows: list.rows.filter(
        (row): row is InvocationV2 =>
          'target_handler_name' in row &&
          row.target_service_ty === 'workflow' &&
          row.target_service_key != null &&
          !changed.has(row.id) &&
          runHandlers.get(row.target_service_name) === row.target_handler_name,
      ),
    };
  };

  let page = await readPage(after);
  for (
    let reads = 1;
    reads < EMPTY_PAGE_READ_LIMIT &&
    !('error' in page) &&
    page.rows.length === 0 &&
    page.next;
    reads += 1
  ) {
    page = await readPage(page.next);
  }
  if ('error' in page) return new Response(page.error, { status: 400 });

  return Response.json({
    rows: page.rows,
    limit: page.limit,
    ...(page.next ? { next: page.next } : {}),
  } satisfies ListWorkflowRunsResponse);
}

export async function getWorkflowRun(
  this: QueryContext,
  service: string,
  workflowId: string,
  scope?: string,
) {
  const handlers = await getWorkflowHandlers(this, service);
  if (!handlers) {
    return notFound(`${service} is not a Workflow service.`);
  }

  const scopeClause = workflowScopeClause(scope);
  const runPromise = findWorkflowRunInvocationId(
    this,
    service,
    workflowId,
    handlers.run,
    scope,
  );
  const recentPromise = this.query(
    `SELECT id
    FROM sys_invocation_status
    WHERE target_service_name = ${quoteSqlString(service)}
      AND target_service_ty = 'workflow'
      AND ${targetServiceKeyClause(workflowId)}
      AND target_handler_name <> ${quoteSqlString(handlers.run)}${scopeClause}
    ORDER BY created_at DESC NULLS LAST
    LIMIT ${RECENT_INVOCATION_QUERY_LIMIT}`,
    'workflows/interactions',
  );
  const [runId, recentResult] = await Promise.all([runPromise, recentPromise]);
  const recentInvocationsTruncated =
    recentResult.rows.length > RECENT_INVOCATION_LIMIT;
  const recentIds = recentResult.rows
    .slice(0, RECENT_INVOCATION_LIMIT)
    .map((row) => String(row['id']));
  const invocationsById = await hydrateInvocations(
    this,
    [...(runId ? [runId] : []), ...recentIds],
    new Date().toISOString(),
  );
  const runInvocation = runId ? invocationsById.get(runId) : undefined;
  const recentInvocations = recentIds.flatMap((id) => {
    const invocation = invocationsById.get(id);
    return invocation ? [invocation] : [];
  });
  if (!runInvocation && recentInvocations.length === 0) {
    return notFound(`Workflow run ${service}/${workflowId} was not found.`);
  }

  return Response.json({
    ...(runInvocation ? { runInvocation } : {}),
    recentInvocations,
    recentInvocationsLimit: RECENT_INVOCATION_LIMIT,
    recentInvocationsTruncated,
  } satisfies WorkflowRunDetailsResponse);
}

export async function getWorkflowRunStats(
  this: QueryContext,
  service: string,
  workflowId: string,
  scope?: string,
  invocationId?: string,
) {
  const handlers = await getWorkflowHandlers(this, service);
  if (!handlers) {
    return notFound(`${service} is not a Workflow service.`);
  }

  const runInvocationId =
    invocationId ||
    (await findWorkflowRunInvocationId(
      this,
      service,
      workflowId,
      handlers.run,
      scope,
    ));
  if (!runInvocationId) {
    return notFound(`Workflow run ${service}/${workflowId} was not found.`);
  }

  const invocationScopeClause = workflowScopeClause(scope, 'si.scope');
  const identityScopeClause = workflowScopeClause(scope);
  const [runResult, promisesResult, interactionResult, stateResult] =
    await Promise.all([
      this.query(
        `SELECT
      stage,
      transitioned_at,
      first_attempt_at,
      first_runnable_at
    FROM sys_vqueue_entry_status
    WHERE entry_id = ${quoteSqlString(runInvocationId)}
    LIMIT 1`,
        'workflows/run-stage',
      ),
      this.query(
        `SELECT COUNT(*) AS pending_promise_count
    FROM sys_promise
    WHERE service_name = ${quoteSqlString(service)}
      AND service_key = ${quoteSqlString(workflowId)}${identityScopeClause}
      AND completed = false`,
        'workflows/pending-promises',
      ),
      this.query(
        `SELECT MAX(si.created_at) AS last_interaction_at
    FROM sys_invocation_status si
    WHERE si.target_service_name = ${quoteSqlString(service)}
      AND si.target_service_ty = 'workflow'
      AND ${targetServiceKeyClause(workflowId, 'si.target_service_key')}
      AND si.target_handler_name <> ${quoteSqlString(handlers.run)}${invocationScopeClause}`,
        'workflows/last-interaction',
      ),
      this.query(
        `SELECT
      COUNT(*) AS num_keys,
      COALESCE(SUM(value_length), 0) AS total_size
    FROM state
    WHERE service_name = ${quoteSqlString(service)}
      AND service_key = ${quoteSqlString(workflowId)}${identityScopeClause}`,
        'state/object-size',
      ),
    ]);

  const runRow = runResult.rows.at(0) as Record<string, unknown> | undefined;
  if (!runRow) {
    return notFound(`Workflow run ${service}/${workflowId} was not found.`);
  }

  const promisesRow = promisesResult.rows.at(0) ?? {};
  const interactionRow = interactionResult.rows.at(0) ?? {};
  const stateRow = stateResult.rows.at(0) ?? {};
  const pendingPromiseCount = Number(promisesRow['pending_promise_count']);
  const numStateKeys = Number(stateRow['num_keys']);
  const totalStateSize = Number(stateRow['total_size']);
  const lastInteractionAt = interactionRow['last_interaction_at'];
  const stage =
    typeof runRow['stage'] === 'string' ? runRow['stage'] : undefined;
  const transitionedAt =
    typeof runRow['transitioned_at'] === 'string'
      ? runRow['transitioned_at']
      : undefined;
  const firstAttemptAt =
    typeof runRow['first_attempt_at'] === 'string'
      ? runRow['first_attempt_at']
      : undefined;
  const firstRunnableAt =
    typeof runRow['first_runnable_at'] === 'string'
      ? runRow['first_runnable_at']
      : undefined;
  const requestTime = new Date().toISOString();
  const duration = firstAttemptAt
    ? durationBetween(
        firstAttemptAt,
        stage === 'finished' ? (transitionedAt ?? requestTime) : requestTime,
      )
    : undefined;
  const queueDuration =
    firstRunnableAt && firstAttemptAt
      ? durationBetween(firstRunnableAt, firstAttemptAt)
      : undefined;
  const waitingToStartDuration =
    !firstAttemptAt &&
    firstRunnableAt &&
    Date.parse(firstRunnableAt) <= Date.parse(requestTime)
      ? durationBetween(firstRunnableAt, requestTime)
      : undefined;

  return Response.json({
    ...(duration ? { duration } : {}),
    ...(queueDuration ? { queueDuration } : {}),
    ...(waitingToStartDuration ? { waitingToStartDuration } : {}),
    pendingPromiseCount:
      Number.isSafeInteger(pendingPromiseCount) && pendingPromiseCount >= 0
        ? pendingPromiseCount
        : 0,
    ...(lastInteractionAt == null
      ? {}
      : { lastInteractionAt: String(lastInteractionAt) }),
    state: {
      numKeys:
        Number.isSafeInteger(numStateKeys) && numStateKeys >= 0
          ? numStateKeys
          : 0,
      totalSize:
        Number.isSafeInteger(totalStateSize) && totalStateSize >= 0
          ? totalStateSize
          : 0,
    },
  } satisfies WorkflowRunStatsResponse);
}
