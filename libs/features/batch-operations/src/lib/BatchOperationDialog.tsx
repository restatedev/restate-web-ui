import { useState, useEffect, useRef, useSyncExternalStore } from 'react';
import { onlineManager } from '@tanstack/react-query';
import { useSummaryInvocationsV2 } from '@restate/data-access-admin-api-hooks';
import { resolveRelativeDateFilters } from '@restate/data-access-query';
import type {
  BatchInvocationsRequestBody,
  BatchInvocationsResponse,
  components,
  FilterItem,
} from '@restate/data-access-admin-api-spec';
import { ConfirmationDialog } from '@restate/ui-dialog';
import { Icon, IconName } from '@restate/ui-icons';
import { Callout } from '@restate/ui-callout';
import { FormFieldSelect, Option } from '@restate/ui-form-field';
import {
  useDurationSinceLastSnapshot,
  SnapshotTimeProvider,
} from '@restate/util-snapshot-time';
import { formatDurations } from '@restate/util-intl';
import { BatchProgressBar } from './BatchProgressBar';
import { Button } from '@restate/ui-button';
import { BatchState } from './types';
import { useBatchMutation } from './useBatchMutation';
import { useProgress } from './useProgress';
import { OPERATION_CONFIG, OperationConfig } from './config';
import {
  QueryClause,
  QueryClauseOperationId,
  QueryClauseType,
  QueryClauseValue,
  parseDateClauseValue,
} from '@restate/ui-query-builder';
import { TruncateWithTooltip } from '@restate/ui-tooltip';
import { tv } from '@restate/util-styles';
import {
  deduplicateFilters,
  friendlyOperationLabel,
  toInvocationV2SummaryFilter,
} from './deduplicateFilters';

function toQueryClauseValue(
  filter: FilterItem,
): QueryClauseValue<QueryClauseType> | undefined {
  if (!('value' in filter)) return undefined;
  if (filter.type === 'DATE') {
    return parseDateClauseValue(filter.value);
  }
  return filter.value;
}

function formatFilterValue(filter: FilterItem) {
  if (!('value' in filter)) return '';
  if (typeof filter.value === 'object') {
    return JSON.stringify(filter.value);
  }
  return filter.value;
}

function BatchOperationContent({
  count,
  isLowerBound,
  config,
  state,
  showScope,
}: {
  count: number | undefined;
  isLowerBound: boolean | undefined;
  config: OperationConfig;
  state: BatchState;
  showScope: boolean;
}) {
  const [now, setNow] = useState(() => Date.now());

  const durationSinceLastSnapshot = useDurationSinceLastSnapshot();
  const duration = formatDurations(durationSinceLastSnapshot(now));
  const hasInvocationIds = state.params && 'invocationIds' in state.params;

  const selectedIds =
    'filters' in state.params
      ? state.params.filters.find(
          (filter) => filter.field === 'id' && filter.isActionImplicitFilter,
        )
      : undefined;
  if (selectedIds?.type === 'STRING_LIST' && count !== undefined) {
    return (
      <p>
        {count} of {selectedIds.value.length} selected invocations{' '}
        {count === 1 ? 'is' : 'are'} backing off.
        {count > 0 &&
          ' Retry only those still backing off when the request is sent?'}
      </p>
    );
  }

  if (count === 0 && !isLowerBound) {
    return (
      <div className="flex flex-col gap-2">
        <p>No invocations match your criteria.</p>
        {!hasInvocationIds && (
          <Filters showScope={showScope} state={state} className="mt-0" />
        )}
        <Callout intent="info" className="mt-2">
          {config.emptyMessage}
        </Callout>
      </div>
    );
  }

  return (
    <div onMouseEnter={() => setNow(Date.now())}>
      {config.description(
        count,
        isLowerBound ?? false,
        `${duration} ago`,
        state.params,
      )}
      {!hasInvocationIds && !selectedIds && (
        <Filters showScope={showScope} state={state} />
      )}
    </div>
  );
}

const filterStyles = tv({
  base: 'mt-4 flex w-full flex-wrap gap-1 overflow-auto rounded-lg border bg-inset p-0.5 shadow-[inset_0_1px_2px_0px_var(--box-shadow-color-inset)]',
});
function Filters({
  state,
  className,
  showScope,
}: {
  state: BatchState;
  className?: string;
  showScope: boolean;
}) {
  const paramsWithFilters =
    'filters' in state.params ? state.params : undefined;

  const hasServiceFilter = paramsWithFilters?.filters.some(
    (filter) => filter.field === 'target_service_name',
  );
  const hasVqueueFilter = paramsWithFilters?.filters.some(
    (filter) => filter.field === 'vqueue_id',
  );
  const isVisibleActionFilter = (filter: FilterItem) =>
    state.type === 'retry-now' &&
    filter.field === 'status' &&
    filter.type === 'STRING' &&
    filter.value === 'backing-off';
  const hasStatusFilter = paramsWithFilters?.filters.some(
    (filter) =>
      filter.field === 'status' &&
      (!filter.isActionImplicitFilter || isVisibleActionFilter(filter)),
  );
  const hasStageFilter = paramsWithFilters?.filters.some(
    (filter) => filter.field === 'stage',
  );
  const implicitServiceFilter: FilterItem = {
    field: 'target_service_name',
    type: 'STRING_LIST',
    operation: 'IN',
    value: [],
  };
  const implicitStatusFilter: FilterItem = {
    field: 'status',
    type: 'STRING_LIST',
    operation: 'IN',
    value: [],
  };
  const paramsWithFiltersWithServiceAndStatus = deduplicateFilters<FilterItem>([
    ...(hasServiceFilter || hasVqueueFilter ? [] : [implicitServiceFilter]),
    ...(hasStatusFilter || hasStageFilter ? [] : [implicitStatusFilter]),
    ...(paramsWithFilters?.filters ?? []).filter(
      // Scope remains in state.params for requests; tenant dialogs only hide its label.
      (filter) =>
        (showScope || filter.field !== 'scope') &&
        (!filter.isActionImplicitFilter || isVisibleActionFilter(filter)),
    ),
  ]);

  return (
    <div className={filterStyles({ className })}>
      {paramsWithFiltersWithServiceAndStatus.map((filter, index) => {
        const clauseSchema = paramsWithFilters?.schema?.find(
          ({ id }) => id === filter.field,
        );
        const queryClause = clauseSchema
          ? new QueryClause(clauseSchema, {
              operation: filter.operation as QueryClauseOperationId,
              value: toQueryClauseValue(filter),
              fieldValue: filter.field,
            })
          : undefined;
        const operationLabel = queryClause?.hasImplicitOperation
          ? ''
          : (queryClause?.operationLabel ??
            friendlyOperationLabel(filter.operation as QueryClauseOperationId));

        return (
          <div
            key={index}
            className="flex min-w-0 items-baseline gap-[0.75ch] rounded-md border bg-surface px-2 py-1 text-xs shadow-xs"
          >
            <span className="shrink-0 whitespace-nowrap">
              {queryClause?.label || filter.field}
            </span>
            {operationLabel
              .split(' ')
              .filter(Boolean)
              .map((segment) => (
                <span className="font-mono" key={segment}>
                  {segment}
                </span>
              ))}
            <TruncateWithTooltip>
              <span className="font-semibold">
                {queryClause &&
                queryClause.type === 'STRING_LIST' &&
                (!queryClause.value.operation ||
                  queryClause.value.operation === 'IN') &&
                (queryClause.isAllSelected || queryClause.isNothingSelected)
                  ? 'Any'
                  : queryClause?.valueLabel || formatFilterValue(filter)}
              </span>
            </TruncateWithTooltip>
          </div>
        );
      })}
    </div>
  );
}

export function BatchOperationDialog({
  state,
  onOpenChange,
  batchSize,
  onProgress,
  showScope = true,
}: {
  state: BatchState;
  onOpenChange: (isOpen: boolean, canClose: boolean) => void;
  batchSize: number;
  showScope?: boolean;
  onProgress: (response: BatchInvocationsResponse) => void;
}) {
  const { reset, ...mutation } = useBatchMutation(
    state.type,
    batchSize,
    onProgress,
    onOpenChange,
    () => state.progressStore.update({ isError: true }),
  );
  const progress = useProgress(state.progressStore);
  const restartSubmitted = useRef(false);
  const online = useSyncExternalStore(onlineManager.subscribe, () =>
    onlineManager.isOnline(),
  );

  useEffect(() => {
    return () => {
      reset();
    };
  }, [reset]);

  const [openedAt] = useState(() => Date.now());
  const params =
    state.params && 'filters' in state.params
      ? {
          ...state.params,
          filters: resolveRelativeDateFilters(state.params.filters, openedAt),
        }
      : state.params;
  const paramsWithFilters = params && 'filters' in params ? params : undefined;
  const summaryFilters = paramsWithFilters
    ? deduplicateFilters(
        paramsWithFilters.filters.map(toInvocationV2SummaryFilter),
      )
    : [];
  const invocationSummary = useSummaryInvocationsV2(
    {
      filters:
        summaryFilters as components['schemas']['InvocationV2FilterItem'][],
      mode: summaryFilters.some(({ field }) => field === 'id')
        ? { type: 'exact' }
        : { type: 'sampled', sampleSize: 1_000_000 },
      view: 'count',
    },
    {
      enabled: paramsWithFilters !== undefined && mutation.isIdle,
      staleTime: 0,
      refetchOnMount: true,
    },
  );

  const [confirmedSummary, setConfirmedSummary] = useState<{
    data: NonNullable<typeof invocationSummary.data>;
    updatedAt: number;
  }>();
  const summaryData =
    confirmedSummary?.data ??
    (invocationSummary.isFetchedAfterMount
      ? invocationSummary.data
      : undefined);
  const summaryUpdatedAt =
    confirmedSummary?.updatedAt ?? invocationSummary.dataUpdatedAt;

  const config = OPERATION_CONFIG[state.type];
  const { count, isLowerBound } =
    'invocationIds' in state.params
      ? { count: state.params.invocationIds.length, isLowerBound: false }
      : {
          count: summaryData?.total,
          isLowerBound: summaryData?.isPartial,
        };
  const isPaused = mutation.isPending && mutation.isPaused(state.id);
  const countFailed =
    paramsWithFilters !== undefined &&
    !confirmedSummary &&
    invocationSummary.isError;
  const showOperationDetails = !countFailed && (count !== 0 || !!isLowerBound);
  const restartInterrupted =
    state.type === 'restart-as-new' && mutation.isError;
  const submitDisabled =
    !online ||
    count === undefined ||
    (count === 0 && !isLowerBound) ||
    countFailed ||
    mutation.isPending ||
    restartInterrupted ||
    progress?.isFinished;

  const warning = restartInterrupted
    ? 'Restart stopped. The last request’s outcome is unknown. Check the results before selecting only the remaining invocations.'
    : isPaused
      ? 'Close to stop this operation. Requests already sent may still complete.'
      : !online && mutation.isIdle
        ? 'You are offline. Reconnect before starting this operation.'
        : undefined;

  useEffect(() => {
    if (count) {
      state.progressStore.update({ total: count });
    }
  }, [count, state.progressStore]);

  return (
    <SnapshotTimeProvider lastSnapshot={summaryUpdatedAt}>
      <ConfirmationDialog
        open={state.isDialogOpen}
        surface={`batch-${state.type}`}
        onOpenChange={(isOpen) => {
          const canClose = !mutation.isPending || isPaused;
          if (isPaused && !isOpen) {
            mutation.cancel(state.id);
          }
          onOpenChange(isOpen, canClose);
        }}
        title={config.title}
        icon={config.icon}
        iconClassName={config.iconClassName}
        description={
          countFailed ? (
            <p>
              Could not verify which invocations match. Close this dialog and
              try again.
            </p>
          ) : (
            <BatchOperationContent
              count={count}
              isLowerBound={isLowerBound}
              config={config}
              state={state}
              showScope={showScope}
            />
          )
        }
        closeText={
          mutation.isPending && !isPaused ? 'Continue in background' : 'Close'
        }
        alertIntent={
          warning
            ? 'warning'
            : showOperationDetails
              ? config.alertIntent
              : undefined
        }
        alertContent={
          warning ?? (showOperationDetails ? config.alertContent : undefined)
        }
        submitText={config.submitText}
        submitVariant={config.submitVariant}
        formMethod={config.formMethod}
        formAction={config.formAction}
        error={countFailed ? invocationSummary.error : mutation.error}
        isSubmitDisabled={submitDisabled}
        onSubmit={(e) => {
          e.preventDefault();
          if (
            submitDisabled ||
            restartSubmitted.current ||
            !onlineManager.isOnline()
          )
            return;
          if (state.type === 'restart-as-new') restartSubmitted.current = true;
          const formData = new FormData(e.currentTarget);
          const selectedDeployment = formData.get('deployment') as
            | 'Keep'
            | 'Latest'
            | undefined;

          if (!confirmedSummary && invocationSummary.data) {
            setConfirmedSummary({
              data: invocationSummary.data,
              updatedAt: invocationSummary.dataUpdatedAt,
            });
          }
          mutation.mutate({
            body: (state.type === 'resume'
              ? { ...params, deployment: selectedDeployment }
              : params) as BatchInvocationsRequestBody,
            id: state.id,
          });
        }}
        footer={
          (mutation.isPending || mutation.isSuccess || mutation.isError) && (
            <div className="flex flex-col gap-3">
              <div className="-translate-y-4 px-2">
                <BatchProgressBar
                  successful={progress?.successful || 0}
                  failed={progress?.failed || 0}
                  total={
                    mutation.isSuccess
                      ? (progress?.successful || 0) + (progress?.failed || 0)
                      : Math.max(
                          count || 0,
                          ((progress?.successful || 0) +
                            (progress?.failed || 0)) *
                            (mutation.isPending ? 1.01 : 1),
                        )
                  }
                  isPending={mutation.isPending && !isPaused}
                  failedInvocations={progress?.failedInvocationIds}
                  isCompleted={mutation.isSuccess}
                >
                  {mutation.isPending && (
                    <Button
                      className="flex items-center gap-1 rounded-md p-1 py-0.5 text-xs"
                      variant="secondary"
                      onClick={() =>
                        isPaused
                          ? mutation.resume(state.id)
                          : mutation.pause(state.id)
                      }
                    >
                      <Icon
                        name={
                          isPaused ? IconName.CirclePlay : IconName.CircleStop
                        }
                        size="sm"
                        className="opacity-70"
                      />
                      {isPaused ? 'Continue' : 'Stop'}
                    </Button>
                  )}
                </BatchProgressBar>
              </div>
            </div>
          )
        }
      >
        {state.type === 'resume' && showOperationDetails && (
          <div className="mt-4">
            <FormFieldSelect
              label={
                <>
                  Deployment
                  <span slot="description">
                    Should each keep its current deployment or switch to the
                    latest?
                  </span>
                </>
              }
              placeholder="Select deployment"
              name="deployment"
              defaultValue="Keep"
              required
              disabled={mutation.isPending}
            >
              <Option value="Keep">Current deployment</Option>
              <Option value="Latest">Latest deployment</Option>
            </FormFieldSelect>
          </div>
        )}
      </ConfirmationDialog>
    </SnapshotTimeProvider>
  );
}
