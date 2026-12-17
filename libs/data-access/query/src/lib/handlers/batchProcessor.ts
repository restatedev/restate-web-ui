import type {
  BatchInvocationsResponse,
  BatchOperationResult,
} from '@restate/data-access-admin-api-spec';
import { isInvocationId } from './shared.js';

export async function batchProcessInvocations(
  invocationIds: string[],
  batchProcessor: (invocationIds: string[]) => Promise<BatchOperationResult>,
): Promise<
  Pick<
    BatchInvocationsResponse,
    'failed' | 'successful' | 'failedInvocationIds'
  >
> {
  const ids = [...new Set(invocationIds.filter(isInvocationId))];
  if (ids.length === 0) {
    return { successful: 0, failed: 0, failedInvocationIds: [] };
  }
  const result = await batchProcessor(ids);
  return {
    successful: result.succeeded.length,
    failed: result.failed.length,
    failedInvocationIds: result.failed.map(({ invocation_id, error }) => ({
      invocationId: invocation_id,
      error,
    })),
  };
}
