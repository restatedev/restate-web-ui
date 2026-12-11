import type { BatchResumeInvocationsRequestBody } from '@restate/data-access-admin-api-spec';
import { type QueryContext } from './shared.js';
import { batchProcessInvocations } from './batchProcessor.js';
import { getInvocationIds } from './getInvocationIds.js';

export async function batchResumeInvocations(
  this: QueryContext,
  request: BatchResumeInvocationsRequestBody,
) {
  const deployment = request.deployment;

  if ('invocationIds' in request) {
    const result = await batchProcessInvocations(
      request.invocationIds,
      (invocationIds) =>
        this.adminApi('/internal/invocations_batch_operations/resume', {
          method: 'POST',
          json: { invocation_ids: invocationIds, deployment },
        }),
    );

    return Response.json({
      ...result,
      total: request.invocationIds.length,
      isTotalLowerBound: false,
      hasMore: false,
    });
  }

  const { invocationIds, hasMore, next } = await getInvocationIds.call(this, {
    filters: request.filters,
    pageSize: request.pageSize,
    after: request.after,
  });

  const result = await batchProcessInvocations(invocationIds, (invocationIds) =>
    this.adminApi('/internal/invocations_batch_operations/resume', {
      method: 'POST',
      json: { invocation_ids: invocationIds, deployment },
    }),
  );

  return Response.json({
    ...result,
    hasMore,
    next,
  });
}
