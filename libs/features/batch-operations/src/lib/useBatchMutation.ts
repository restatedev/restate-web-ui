import {
  useBatchCancelInvocations,
  useBatchPauseInvocations,
  useBatchPurgeInvocations,
  useBatchKillInvocations,
  useBatchResumeInvocations,
  useBatchRestateAsNewInvocations,
} from '@restate/data-access-admin-api-hooks';
import type { BatchInvocationsResponse } from '@restate/data-access-admin-api-spec';
import {
  showInfoNotification,
  showSuccessNotification,
} from '@restate/ui-notification';
import { formatNumber, formatPlurals } from '@restate/util-intl';
import { OperationType } from './types';

export function useBatchMutation(
  type: OperationType,
  batchSize: number,
  onProgress: (response: BatchInvocationsResponse) => void,
  onOpenChange: (isOpen: boolean, canClose: boolean) => void,
  onError: VoidFunction,
) {
  const cancelMutation = useBatchCancelInvocations(batchSize, {
    onProgress,
    onSuccess(data, variables, onMutateResult, context) {
      if (data?.failed === 0) {
        showSuccessNotification(
          `Successfully cancelled ${formatNumber(data.successful)} ${formatPlurals(data.successful, { one: 'invocation', other: 'invocations' })}`,
        );
        onOpenChange(false, true);
      }
    },
    onError(error, variables, onMutateResult, context) {
      onError?.();
    },
  });

  const pauseMutation = useBatchPauseInvocations(batchSize, {
    onProgress,
    onSuccess(data, variables, onMutateResult, context) {
      if (data?.failed === 0) {
        showSuccessNotification(
          `Successfully paused ${formatNumber(data.successful)} ${formatPlurals(data.successful, { one: 'invocation', other: 'invocations' })}`,
        );
        onOpenChange(false, true);
      }
    },
    onError(error, variables, onMutateResult, context) {
      onError?.();
    },
  });

  const resumeMutation = useBatchResumeInvocations(batchSize, {
    onProgress,
    onSuccess(data, variables, onMutateResult, context) {
      if (data?.failed === 0) {
        showSuccessNotification(
          `Successfully resumed ${formatNumber(data.successful)} ${formatPlurals(data.successful, { one: 'invocation', other: 'invocations' })}`,
        );
        onOpenChange(false, true);
      }
    },
    onError(error, variables, onMutateResult, context) {
      onError?.();
    },
  });

  const retryNowMutation = useBatchResumeInvocations(batchSize, {
    onProgress,
    onSuccess(data, { body }) {
      if (!data) return;
      const { successful, failed } = data;
      const selection =
        body && 'filters' in body
          ? body.filters.find(
              (filter) =>
                filter.field === 'id' && filter.isActionImplicitFilter,
            )
          : undefined;
      const skipped =
        selection?.type === 'STRING_LIST'
          ? new Set(selection.value).size - successful - failed
          : 0;
      const retried = `${formatNumber(successful)} ${formatPlurals(successful, { one: 'invocation', other: 'invocations' })}`;
      if (skipped > 0) {
        const reason = formatPlurals(skipped, {
          one: 'invocation that was not backing off',
          other: 'invocations that were not backing off',
        });
        const message = `Skipped ${formatNumber(skipped)} ${reason}.`;
        showInfoNotification(
          successful ? `Retried ${retried}. ${message}` : message,
        );
      } else if (failed === 0) {
        if (successful === 0) {
          showInfoNotification('No matching invocations were backing off.');
        } else {
          showSuccessNotification(`Successfully retried ${retried}`);
        }
      }
      if (failed === 0) onOpenChange(false, true);
    },
    onError(error, variables, onMutateResult, context) {
      onError?.();
    },
  });

  const killMutation = useBatchKillInvocations(batchSize, {
    onProgress,
    onSuccess(data, variables, onMutateResult, context) {
      if (data?.failed === 0) {
        showSuccessNotification(
          `Successfully killed ${formatNumber(data.successful)} ${formatPlurals(data.successful, { one: 'invocation', other: 'invocations' })}`,
        );
        onOpenChange(false, true);
      }
    },
    onError(error, variables, onMutateResult, context) {
      onError?.();
    },
  });
  const restartAsNewMutation = useBatchRestateAsNewInvocations(batchSize, {
    onProgress,
    onSuccess(data, variables, onMutateResult, context) {
      if (data?.failed === 0) {
        showSuccessNotification(
          `Successfully restarted ${formatNumber(data.successful)} ${formatPlurals(data.successful, { one: 'invocation', other: 'invocations' })}`,
        );
        onOpenChange(false, true);
      }
    },
    onError(error, variables, onMutateResult, context) {
      onError?.();
    },
  });

  const purgeMutation = useBatchPurgeInvocations(batchSize, {
    onProgress,
    onSuccess(data, variables, onMutateResult, context) {
      if (data?.failed === 0) {
        showSuccessNotification(
          `Successfully purged ${formatNumber(data.successful)} ${formatPlurals(data.successful, { one: 'invocation', other: 'invocations' })}`,
        );
        onOpenChange(false, true);
      }
    },
    onError(error, variables, onMutateResult, context) {
      onError?.();
    },
  });

  switch (type) {
    case 'resume':
      return resumeMutation;
    case 'retry-now':
      return retryNowMutation;
    case 'cancel':
      return cancelMutation;
    case 'kill':
      return killMutation;
    case 'pause':
      return pauseMutation;
    case 'purge':
      return purgeMutation;
    case 'restart-as-new':
      return restartAsNewMutation;

    default:
      throw Error('not supported');
  }
}
