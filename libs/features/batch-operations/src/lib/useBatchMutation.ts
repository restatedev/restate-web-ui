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
import { OPERATION_CONFIG } from './config';
import type { OperationType } from './types';

export function useBatchMutation(
  type: OperationType,
  batchSize: number,
  onProgress: (response: BatchInvocationsResponse) => void,
  onOpenChange: (isOpen: boolean, canClose: boolean) => void,
  onError: VoidFunction,
) {
  const options = {
    onProgress,
    onError,
    onSuccess(data: BatchInvocationsResponse | undefined) {
      if (!data || data.failed > 0) return;
      if (data.successful === 0) {
        showInfoNotification('No invocations matched when the operation ran.');
      } else {
        const action = OPERATION_CONFIG[type].completedText.toLowerCase();
        showSuccessNotification(
          `Successfully ${action} ${formatNumber(data.successful)} ${formatPlurals(data.successful, { one: 'invocation', other: 'invocations' })}`,
        );
      }
      onOpenChange(false, true);
    },
  };
  const cancelMutation = useBatchCancelInvocations(batchSize, options);
  const pauseMutation = useBatchPauseInvocations(batchSize, options);
  const resumeMutation = useBatchResumeInvocations(batchSize, options);
  const killMutation = useBatchKillInvocations(batchSize, options);
  const restartAsNewMutation = useBatchRestateAsNewInvocations(
    batchSize,
    options,
  );
  const purgeMutation = useBatchPurgeInvocations(batchSize, options);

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
    onError,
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
