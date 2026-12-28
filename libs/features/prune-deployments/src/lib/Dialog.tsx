import { useFeatures } from '@restate/data-access-admin-api';
import {
  useListDeployments,
  useListDrainedDeployments,
} from '@restate/data-access-admin-api-hooks';
import { INVOCATION_AFFINITY_COLUMNS_FEATURE } from '@restate/data-access-query';
import {
  Deployment,
  DeploymentStatusBadge,
  getDeploymentLifecycle,
  getLatestAfterDelete,
  LatestAfterDeleteItems,
  useDeploymentAffinityWarning,
} from '@restate/features-deployment';
import { Callout } from '@restate/ui-callout';
import { Button, SubmitButton } from '@restate/ui-button';
import {
  DialogClose,
  DialogContent,
  DialogFooter,
  QueryDialog,
  DialogTitle,
} from '@restate/ui-dialog';
import { ErrorBanner } from '@restate/ui-error';
import { Link } from '@restate/ui-link';
import { showSuccessNotification } from '@restate/ui-notification';
import { formatNumber, formatPlurals } from '@restate/util-intl';
import { tv } from '@restate/util-styles';
import { type FormEvent, type ReactNode, useState } from 'react';
import { Form, useSearchParams } from 'react-router';
import {
  DELETE_SELECTED_DEPLOYMENTS_QUERY,
  PRUNE_DRAINED_DEPLOYMENTS_QUERY,
} from './constants';
import { PruneDeploymentsProgressBar } from './PruneDeploymentsProgressBar';
import { useDeleteDeployments } from './useDeleteDeployments';
import { Skeleton } from '@restate/ui-loading';

const INITIAL_VISIBLE_DEPLOYMENTS = 25;
const VISIBLE_DEPLOYMENTS_STEP = 25;

const footerActionsStyles = tv({
  base: 'grid grid-cols-2 gap-2',
});

function removePruneDeploymentsQueryParam(prev: URLSearchParams) {
  prev.delete(PRUNE_DRAINED_DEPLOYMENTS_QUERY);
  return prev;
}

function removeDeleteSelectedDeploymentsQueryParam(prev: URLSearchParams) {
  prev.delete(DELETE_SELECTED_DEPLOYMENTS_QUERY);
  return prev;
}

function DeploymentListSkeleton() {
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-2">
        <Skeleton shape="block" className="block h-4 w-5/6" />
        <Skeleton shape="block" className="block h-4 w-3/5" />
      </div>
      <div className="max-h-80 overflow-auto rounded-2xl border border-tint bg-inset p-1 shadow-[inset_0_1px_2px_0px_var(--box-shadow-color-inset)]">
        <div className="flex flex-col gap-1">
          {Array.from({ length: 4 }, (_, index) => (
            <div
              key={index}
              className="flex items-center gap-3 rounded-xl border border-tint bg-surface p-2"
            >
              <Skeleton shape="block" className="block h-6 w-6" />
              <Skeleton shape="block" className="block h-5 w-2/5" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function DeploymentList({
  deploymentIds,
  visibleCount,
  onShowMore,
  listLabel,
  renderStatus,
}: {
  deploymentIds: string[];
  visibleCount: number;
  onShowMore: VoidFunction;
  listLabel: string;
  renderStatus?: (deploymentId: string) => ReactNode;
}) {
  const visibleDeploymentIds = deploymentIds.slice(0, visibleCount);
  const hiddenCount = deploymentIds.length - visibleDeploymentIds.length;
  const nextCount = Math.min(VISIBLE_DEPLOYMENTS_STEP, hiddenCount);

  return (
    <div className="flex flex-col gap-2">
      <div className="max-h-80 overflow-auto rounded-2xl border border-tint bg-inset p-1 shadow-[inset_0_1px_2px_0px_var(--box-shadow-color-inset)]">
        <div className="flex flex-col gap-1">
          {visibleDeploymentIds.map((deploymentId) => (
            <div
              key={deploymentId}
              className="flex items-center gap-3 rounded-xl border border-tint bg-surface p-2"
            >
              <Deployment
                deploymentId={deploymentId}
                showLink={false}
                className="min-w-0 flex-auto"
              />
              {renderStatus?.(deploymentId)}
            </div>
          ))}
        </div>
      </div>
      {hiddenCount > 0 && (
        <div className="flex items-center justify-between gap-4 text-0.5xs text-muted">
          <span>
            Showing {formatNumber(visibleDeploymentIds.length)} of{' '}
            {formatNumber(deploymentIds.length)} {listLabel}{' '}
            {formatPlurals(deploymentIds.length, {
              one: 'deployment',
              other: 'deployments',
            })}
          </span>
          <Button
            variant="icon"
            className="px-3 py-1 text-0.5xs"
            onClick={onShowMore}
          >
            Show {formatNumber(nextCount)} more
          </Button>
        </div>
      )}
    </div>
  );
}

export function PruneDrainedDeploymentsDialog() {
  const [searchParams, setSearchParams] = useSearchParams();
  const isOpen = searchParams.has(PRUNE_DRAINED_DEPLOYMENTS_QUERY);

  const removeDialogQueryParam = () => {
    setSearchParams(removePruneDeploymentsQueryParam, {
      preventScrollReset: true,
    });
  };

  return (
    <QueryDialog query={PRUNE_DRAINED_DEPLOYMENTS_QUERY}>
      {isOpen && (
        <DeleteDeploymentsDialogContent
          mode="drained"
          onSuccessClose={removeDialogQueryParam}
        />
      )}
    </QueryDialog>
  );
}

export function DeleteSelectedDeploymentsDialog({
  deploymentIds,
  onDeleted,
}: {
  deploymentIds: string[];
  onDeleted: VoidFunction;
}) {
  const [searchParams, setSearchParams] = useSearchParams();
  const isOpen = searchParams.has(DELETE_SELECTED_DEPLOYMENTS_QUERY);

  const handleSuccess = () => {
    onDeleted();
    setSearchParams(removeDeleteSelectedDeploymentsQueryParam, {
      preventScrollReset: true,
    });
  };

  return (
    <QueryDialog query={DELETE_SELECTED_DEPLOYMENTS_QUERY}>
      {isOpen && (
        <DeleteDeploymentsDialogContent
          mode="selected"
          selectedDeploymentIds={deploymentIds}
          onSuccessClose={handleSuccess}
        />
      )}
    </QueryDialog>
  );
}

function DeleteDeploymentsDialogContent({
  mode,
  selectedDeploymentIds = [],
  onSuccessClose,
}: {
  mode: 'drained' | 'selected';
  selectedDeploymentIds?: string[];
  onSuccessClose: VoidFunction;
}) {
  const {
    data: drainedDeploymentIds = new Set(),
    idleDeploymentIds,
    isPending: isDrainedPending,
    error: drainedDeploymentsError,
    recheck,
  } = useListDrainedDeployments({ refetchOnMount: 'always' }, true);
  const {
    data: deploymentsData,
    isPending: isDeploymentsPending,
    error: deploymentsError,
  } = useListDeployments({
    refetchOnMount: 'always',
  });
  const deleteDeployments = useDeleteDeployments();
  const [visibleCount, setVisibleCount] = useState(INITIAL_VISIBLE_DEPLOYMENTS);
  const [isRechecking, setIsRechecking] = useState(false);
  const [hasChanged, setHasChanged] = useState(false);

  const isSelectedMode = mode === 'selected';
  const isInUse = (deploymentId: string) =>
    !idleDeploymentIds?.has(deploymentId);
  const inUseDeploymentIds = isSelectedMode
    ? selectedDeploymentIds.filter(isInUse)
    : [];
  const availableDeploymentIds = isSelectedMode
    ? [
        ...inUseDeploymentIds,
        ...selectedDeploymentIds.filter((id) => !isInUse(id)),
      ]
    : Array.from(drainedDeploymentIds);
  const checksAffinity = useFeatures().has(INVOCATION_AFFINITY_COLUMNS_FEATURE);
  const affinityWarning = useDeploymentAffinityWarning(
    availableDeploymentIds.length,
  );
  const uncheckedAffinityWarning = checksAffinity ? null : affinityWarning;
  const isLoading = isDrainedPending || isDeploymentsPending;
  const loadError = drainedDeploymentsError ?? deploymentsError;
  const namedCount = availableDeploymentIds.filter(
    (deploymentId) =>
      deploymentsData?.deployments.get(deploymentId)?.version_id,
  ).length;
  const latestAfterDelete = getLatestAfterDelete(
    deploymentsData,
    availableDeploymentIds,
  );
  const run = deleteDeployments.progress;
  const isRunning = isRechecking || deleteDeployments.isPending;
  const total = run ? run.deploymentIds.length : availableDeploymentIds.length;
  const canSubmit =
    !run &&
    !isRunning &&
    !isLoading &&
    !loadError &&
    availableDeploymentIds.length > 0;

  const submitHandler = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canSubmit) {
      return;
    }
    setIsRechecking(true);
    const current = await recheck();
    setIsRechecking(false);
    if (!current) {
      return;
    }
    const shownIds = isSelectedMode ? idleDeploymentIds : drainedDeploymentIds;
    const currentIds = isSelectedMode ? current.idleIds : current.drainedIds;
    const isNeededAgain = availableDeploymentIds.some(
      (id) => shownIds?.has(id) && !currentIds.has(id),
    );
    setHasChanged(isNeededAgain);
    if (isNeededAgain) {
      return;
    }
    const isLatest = (deploymentId: string) =>
      Boolean(deploymentsData?.roles?.get(deploymentId)?.latestFor.length);
    const latestLast = [
      ...availableDeploymentIds.filter((id) => !isLatest(id)),
      ...availableDeploymentIds.filter(isLatest),
    ];
    const result = await deleteDeployments.mutateAsync(latestLast);

    if (result.failedCount === 0) {
      const deletedCount = availableDeploymentIds.length;

      showSuccessNotification(
        `Successfully deleted ${formatNumber(deletedCount)} ${isSelectedMode ? 'selected' : 'drained'} ${formatPlurals(
          deletedCount,
          {
            one: 'deployment',
            other: 'deployments',
          },
        )}`,
      );
      onSuccessClose();
    }
  };

  return (
    <DialogContent className="max-w-2xl" isDismissable={!isRunning}>
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-2">
          <DialogTitle>
            {isSelectedMode
              ? 'Delete selected deployments'
              : 'Delete drained deployments'}
          </DialogTitle>
          {isLoading ? (
            <DeploymentListSkeleton />
          ) : loadError ? (
            <ErrorBanner error={loadError} />
          ) : !run ? (
            availableDeploymentIds.length === 0 ? (
              <p className="text-sm text-muted">
                {isSelectedMode
                  ? 'There are no selected deployments to delete.'
                  : 'There are no drained deployments to delete right now.'}
              </p>
            ) : (
              <>
                <p className="text-sm text-muted">
                  {isSelectedMode ? (
                    <>
                      Review the {formatNumber(availableDeploymentIds.length)}{' '}
                      selected{' '}
                      {formatPlurals(availableDeploymentIds.length, {
                        one: 'deployment',
                        other: 'deployments',
                      })}{' '}
                      below and confirm if you want to delete{' '}
                      {formatPlurals(availableDeploymentIds.length, {
                        one: 'it',
                        other: 'them',
                      })}
                      .
                    </>
                  ) : (
                    <>
                      {formatPlurals(availableDeploymentIds.length, {
                        one: `This drained deployment isn't the latest for any service${uncheckedAffinityWarning ? '' : ' and has no unfinished invocations'}.`,
                        other: `These ${formatNumber(availableDeploymentIds.length)} drained deployments aren't the latest for any service${uncheckedAffinityWarning ? '' : ' and have no unfinished invocations'}.`,
                      })}{' '}
                      Review the list below and confirm if you want to proceed.
                    </>
                  )}{' '}
                  This removes the deployment registrations from Restate.
                </p>
                <ul className="flex list-disc flex-col gap-1 pl-5 text-sm wrap-anywhere text-muted empty:hidden">
                  {namedCount > 0 && (
                    <li>
                      Requests with the version header of{' '}
                      {namedCount === 1
                        ? availableDeploymentIds.length === 1
                          ? 'this deployment'
                          : 'one of them'
                        : `${formatNumber(namedCount)} of them`}{' '}
                      will fail with 404
                    </li>
                  )}
                  <LatestAfterDeleteItems
                    data={deploymentsData}
                    {...latestAfterDelete}
                  />
                  {uncheckedAffinityWarning && (
                    <li>{uncheckedAffinityWarning}</li>
                  )}
                </ul>
                {hasChanged && (
                  <Callout title="Nothing was deleted">
                    Some deployments changed while this dialog was open. Check
                    the list and confirm again.
                  </Callout>
                )}
                {inUseDeploymentIds.length > 0 && (
                  <Callout intent="warning" title="Deployments in use">
                    {formatNumber(inUseDeploymentIds.length)} selected{' '}
                    {formatPlurals(inUseDeploymentIds.length, {
                      one: 'deployment',
                      other: 'deployments',
                    })}
                    {inUseDeploymentIds.length <
                      availableDeploymentIds.length && ', listed first,'}{' '}
                    {formatPlurals(inUseDeploymentIds.length, {
                      one: 'is the latest for a service or still has unfinished invocations. Deleting it',
                      other:
                        'are the latest for a service or still have unfinished invocations. Deleting them',
                    })}{' '}
                    might break in-flight invocations. Use caution.{' '}
                    <Link
                      rel="noopener noreferrer"
                      target="_blank"
                      href="https://docs.restate.dev/services/versioning#removing-a-service"
                      intent="warning"
                    >
                      Learn more…
                    </Link>
                  </Callout>
                )}
                <DeploymentList
                  deploymentIds={availableDeploymentIds}
                  visibleCount={visibleCount}
                  listLabel={isSelectedMode ? 'selected' : 'drained'}
                  renderStatus={
                    isSelectedMode
                      ? (deploymentId) => (
                          <DeploymentStatusBadge
                            lifecycle={getDeploymentLifecycle(
                              deploymentsData?.roles?.get(deploymentId),
                              drainedDeploymentIds.has(deploymentId),
                            )}
                            showLatest
                          />
                        )
                      : undefined
                  }
                  onShowMore={() =>
                    setVisibleCount((count) => count + VISIBLE_DEPLOYMENTS_STEP)
                  }
                />
              </>
            )
          ) : (
            <PruneDeploymentsProgressBar
              successful={run.successfulDeploymentIds.length}
              failed={run.failedCount}
              total={total}
              isPending={isRunning}
              failedDeployments={run.failedDeployments}
            />
          )}
        </div>
        <DialogFooter>
          <Form onSubmit={submitHandler}>
            <div className="flex flex-col gap-2">
              {run?.error && <ErrorBanner error={run.error} />}
              <div className={footerActionsStyles()}>
                <DialogClose>
                  <Button variant="secondary" disabled={isRunning} autoFocus>
                    Close
                  </Button>
                </DialogClose>
                <SubmitButton
                  variant="destructive"
                  isPending={isRunning}
                  disabled={!canSubmit}
                >
                  Delete deployments
                </SubmitButton>
              </div>
            </div>
          </Form>
        </DialogFooter>
      </div>
    </DialogContent>
  );
}
