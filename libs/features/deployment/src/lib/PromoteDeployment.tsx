import { useEffect, useId, type FormEvent } from 'react';
import { Form, useSearchParams } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import {
  invalidateListServices,
  useListDeployments,
  usePromoteDeployment,
} from '@restate/data-access-admin-api-hooks';
import { useAdminBaseUrl } from '@restate/data-access-admin-api';
import { useRestateContext } from '@restate/features-restate-context';
import { Button, SubmitButton } from '@restate/ui-button';
import {
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogTitle,
  QueryDialog,
} from '@restate/ui-dialog';
import { ErrorBanner } from '@restate/ui-error';
import { showSuccessNotification } from '@restate/ui-notification';
import { PROMOTE_DEPLOYMENT_QUERY_PARAM } from './constants';
import { deploymentName } from './deploymentLabel';
import { Revision } from './Revision';
import { TruncateWithTooltip } from '@restate/ui-tooltip';
import { formatList } from '@restate/util-intl';

type Change = {
  service: string;
  revision: number;
  direction: 'forward' | 'back' | 'none';
  fromId?: string;
  fromRevision?: number;
};

export function promoteWording(isRollback: boolean) {
  return isRollback
    ? {
        action: 'Roll back',
        menu: 'Roll back to this deployment',
        title: (name: string) => `Roll back to ${name}?`,
      }
    : {
        action: 'Promote',
        menu: 'Promote',
        title: (name: string) => `Promote ${name}?`,
      };
}

export function usePromoteChanges(deploymentId?: string | null) {
  const { data, isPending, isLatestPending } = useListDeployments({
    refetchOnMount: false,
  });
  const deployment = deploymentId
    ? data?.deployments.get(deploymentId)
    : undefined;
  const changes: Change[] = (deployment?.services ?? [])
    .map(({ name, revision }) => {
      const serviceData = data?.services.get(name);
      const fromId = serviceData?.latestDeploymentId;
      const fromRevision = serviceData?.latestRevision;
      const direction: Change['direction'] =
        fromId === deploymentId || fromRevision === undefined
          ? 'none'
          : revision > fromRevision
            ? 'forward'
            : 'back';
      return { service: name, revision, direction, fromId, fromRevision };
    })
    .sort((a, b) => a.service.localeCompare(b.service));
  const changing = changes.filter(({ direction }) => direction !== 'none');
  const isRollback =
    changing.length > 0 &&
    changing.every(({ direction }) => direction === 'back');
  const isReady = Boolean(data?.roles);
  const isLoading = !isReady && (isPending || isLatestPending);
  return {
    deployment,
    data,
    changes,
    changing,
    isRollback,
    isReady,
    isLoading,
  };
}

export function PromoteDeployment() {
  const formId = useId();
  const [searchParams, setSearchParams] = useSearchParams();
  const deploymentId = searchParams.get(PROMOTE_DEPLOYMENT_QUERY_PARAM);
  const { tunnel } = useRestateContext();
  const baseUrl = useAdminBaseUrl();
  const queryClient = useQueryClient();
  const {
    deployment,
    data,
    changes,
    changing,
    isRollback,
    isReady,
    isLoading,
  } = usePromoteChanges(deploymentId);
  const wording = promoteWording(isRollback);
  const name = deploymentName(deployment, tunnel) ?? String(deploymentId);
  const { mutate, isPending, error } = usePromoteDeployment(
    String(deploymentId),
    {
      onSuccess() {
        const names = formatList(changing.map(({ service }) => service));
        showSuccessNotification(
          isRollback && wording.action === 'Roll back'
            ? `Rolled back ${names} to ${name}.`
            : `${name} is now the latest for ${names}.`,
        );
        setSearchParams(
          (old) => {
            old.delete(PROMOTE_DEPLOYMENT_QUERY_PARAM);
            return old;
          },
          { preventScrollReset: true },
        );
      },
    },
  );

  useEffect(() => {
    if (deploymentId) {
      void invalidateListServices(queryClient, baseUrl);
    }
  }, [deploymentId, queryClient, baseUrl]);

  const previousIds = Array.from(
    new Set(changing.map(({ fromId }) => fromId).filter(Boolean)),
  ) as string[];
  const previousRole =
    previousIds.length === 1
      ? data?.roles?.get(previousIds[0] ?? '')
      : undefined;
  const previousName =
    previousRole &&
    previousRole.olderFor.length === 0 &&
    previousRole.newerFor.length === 0
      ? deploymentName(data?.deployments.get(previousIds[0] ?? ''), tunnel)
      : undefined;
  const nameOf = (id?: string) =>
    id ? (deploymentName(data?.deployments.get(id), tunnel) ?? id) : '';

  const submitHandler = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    mutate({
      parameters: { path: { deployment: String(deploymentId) } },
      body: { dry_run: false },
    });
  };

  const isNoop = Boolean(deployment) && isReady && changing.length === 0;

  return (
    <QueryDialog query={PROMOTE_DEPLOYMENT_QUERY_PARAM}>
      <DialogContent className="max-w-lg">
        <div className="flex flex-col gap-3">
          <DialogTitle>
            {isNoop ? `${name} is already the latest` : wording.title(name)}
          </DialogTitle>
          {isNoop ? (
            <p className="text-sm text-muted">
              New invocations of all its services already run on it.
            </p>
          ) : !isReady ? (
            <>
              <p className="text-sm text-muted">
                New invocations of all its services will run on {name}.
              </p>
              {!isLoading && (
                <p className="text-sm text-muted">
                  Couldn&apos;t load the current latest deployments, so the
                  changes can&apos;t be listed.
                </p>
              )}
            </>
          ) : (
            <>
              <p className="text-sm text-muted">
                New invocations of these services will run on {name}
                {isRollback ? ' again' : ''}:
              </p>
              <ul className="flex flex-col divide-y divide-default rounded-xl border bg-surface px-3">
                {changes.map((change) => (
                  <li
                    key={change.service}
                    className="flex min-w-0 items-center gap-3 py-2"
                  >
                    <span className="max-w-[60%] shrink-0 truncate text-sm font-medium text-secondary">
                      {change.service}
                    </span>
                    <span className="ml-auto flex min-w-0 items-center gap-1.5 text-xs text-muted">
                      {change.direction === 'none' ? (
                        'already the latest'
                      ) : (
                        <>
                          <TruncateWithTooltip
                            hideCopy
                            containerClassName="min-w-0"
                          >
                            {change.direction === 'back' ? 'back from' : 'from'}{' '}
                            {nameOf(change.fromId)}
                          </TruncateWithTooltip>
                          {change.fromRevision !== undefined && (
                            <Revision revision={change.fromRevision} />
                          )}
                        </>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
              <p className="text-sm text-muted">
                In-flight invocations finish on the deployment they started on.
                {previousName &&
                  (isRollback
                    ? ` To undo, promote ${previousName} again.`
                    : ` To undo, roll back to ${previousName}.`)}
              </p>
            </>
          )}
          <Form id={formId} onSubmit={submitHandler}>
            <DialogFooter>
              <div className="flex flex-col gap-2">
                {error && <ErrorBanner errors={[error]} />}
                <div className="flex gap-2">
                  <DialogClose>
                    <Button
                      variant="secondary"
                      className="flex-auto"
                      disabled={isPending}
                    >
                      {isNoop ? 'Close' : 'Cancel'}
                    </Button>
                  </DialogClose>
                  {!isNoop && (
                    <SubmitButton
                      form={formId}
                      className="flex-auto"
                      disabled={!deployment}
                    >
                      {wording.action}
                    </SubmitButton>
                  )}
                </div>
              </div>
            </DialogFooter>
          </Form>
        </div>
      </DialogContent>
    </QueryDialog>
  );
}
