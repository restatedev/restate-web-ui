import { useId, type FormEvent } from 'react';
import { Form, useSearchParams } from 'react-router';
import {
  useListDeployments,
  usePromoteDeployment,
} from '@restate/data-access-admin-api-hooks';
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
import { TruncateMiddle, TruncateWithTooltip } from '@restate/ui-tooltip';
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

export function usePromoteChanges(
  deploymentId?: string | null,
  { refetchOnMount = false }: { refetchOnMount?: false | 'always' } = {},
) {
  const { data, isPending, isLatestPending, error } = useListDeployments({
    refetchOnMount,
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
  const isReady = Boolean(deployment && data?.roles && !error);
  const isLoading = !isReady && (isPending || isLatestPending);
  return {
    deployment,
    data,
    changes,
    changing,
    isRollback,
    isReady,
    isLoading,
    error,
  };
}

export function PromoteDeployment() {
  const [searchParams] = useSearchParams();
  const deploymentId = searchParams.get(PROMOTE_DEPLOYMENT_QUERY_PARAM);
  return (
    <QueryDialog query={PROMOTE_DEPLOYMENT_QUERY_PARAM}>
      {deploymentId && (
        <PromoteDeploymentContent
          key={deploymentId}
          deploymentId={deploymentId}
        />
      )}
    </QueryDialog>
  );
}

function PromoteDeploymentContent({ deploymentId }: { deploymentId: string }) {
  const formId = useId();
  const [, setSearchParams] = useSearchParams();
  const { tunnel } = useRestateContext();
  const {
    deployment,
    data,
    changes,
    changing,
    isRollback,
    isReady,
    isLoading,
    error: loadError,
  } = usePromoteChanges(deploymentId, { refetchOnMount: 'always' });
  const wording = promoteWording(isRollback);
  const name = deploymentName(deployment, tunnel) ?? deploymentId;
  const { mutate, isPending, error } = usePromoteDeployment(deploymentId, {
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
  });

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

  const canSubmit = isReady && changing.length > 0 && !isPending;
  const submitHandler = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canSubmit) {
      return;
    }
    mutate({
      parameters: { path: { deployment: deploymentId } },
      body: { dry_run: false },
    });
  };

  const isNoop = isReady && changing.length === 0;
  const title = isNoop ? `${name} is already the latest` : wording.title(name);

  return (
    <DialogContent className="max-w-lg">
      <div className="flex flex-col gap-3 wrap-anywhere">
        <DialogTitle>
          {deployment?.version_id && !isNoop ? (
            <TruncateWithTooltip tooltipContent={title} hideCopy>
              <TruncateMiddle
                text={title}
                end={8}
                monospace={false}
                className="flex"
              />
            </TruncateWithTooltip>
          ) : (
            title
          )}
        </DialogTitle>
        {isNoop ? (
          <p className="text-sm text-muted">
            New invocations of all its services already run on it.
          </p>
        ) : isLoading ? (
          <p className="text-sm text-muted">Loading deployment changes…</p>
        ) : loadError ? (
          <ErrorBanner error={loadError} />
        ) : !isReady ? (
          <p className="text-sm text-muted">
            This deployment is no longer registered.
          </p>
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
                        <span className="shrink-0">
                          {change.direction === 'back' ? 'back from' : 'from'}
                        </span>
                        <TruncateWithTooltip
                          hideCopy
                          containerClassName="min-w-0"
                          tooltipContent={nameOf(change.fromId)}
                        >
                          <TruncateMiddle
                            text={nameOf(change.fromId)}
                            start={4}
                            end={7}
                            monospace={false}
                            className="flex"
                          />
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
                    disabled={!canSubmit}
                    isPending={isPending}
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
  );
}
