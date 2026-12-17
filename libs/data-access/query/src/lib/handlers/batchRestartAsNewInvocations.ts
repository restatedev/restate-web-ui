import type {
  BatchInvocationsRequestBody,
  components,
} from '@restate/data-access-admin-api-spec';
import { type QueryContext } from './shared.js';
import { batchProcessInvocations } from './batchProcessor.js';
import { getInvocationIds } from './getInvocationIds.js';

export async function batchRestartAsNewInvocations(
  this: QueryContext,
  request: BatchInvocationsRequestBody,
) {
  const { invocationIds, hasMore, next } =
    'invocationIds' in request
      ? {
          invocationIds: request.invocationIds,
          hasMore: false,
          next: undefined,
        }
      : await getInvocationIds.call(this, { ...request, order: 'DESC' });

  const result = await batchProcessInvocations(invocationIds, async (ids) => {
    const { succeeded, failed } = await this.adminApi<
      components['schemas']['BatchRestartAsNewResult']
    >('/internal/invocations_batch_operations/restart-as-new', {
      method: 'POST',
      json: { invocation_ids: ids },
    });
    const restarted = succeeded.map(
      ({ old_invocation_id }) => old_invocation_id,
    );
    const reported = new Set([
      ...restarted,
      ...failed.map(({ invocation_id }) => invocation_id),
    ]);
    if (
      succeeded.length + failed.length !== ids.length ||
      ids.some((id) => !reported.has(id)) ||
      succeeded.some(({ new_invocation_id }) => !new_invocation_id)
    ) {
      throw new Error('Could not confirm every restart.');
    }
    if (hasMore && next) {
      const boundary = new Set(next.ids);
      for (const { old_invocation_id, new_invocation_id } of succeeded) {
        if (boundary.has(old_invocation_id)) next.ids.push(new_invocation_id);
      }
    }
    return {
      succeeded: restarted,
      failed,
    };
  });

  return Response.json({
    ...result,
    hasMore,
    next,
  });
}
