import {
  DialogClose,
  DialogContent,
  DialogFooter,
  QueryDialog,
  DialogTitle,
} from '@restate/ui-dialog';
import { DELETE_DEPLOYMENT_QUERY_PARAM } from './constants';
import { Form, useLocation, useNavigate, useSearchParams } from 'react-router';
import { Button, SubmitButton } from '@restate/ui-button';
import { ErrorBanner } from '@restate/ui-error';
import { FormFieldInput } from '@restate/ui-form-field';
import { FormEvent, useId, useState } from 'react';
import { getEndpoint } from '@restate/data-access-admin-api-spec';
import { useFeatures } from '@restate/data-access-admin-api';
import { INVOCATION_AFFINITY_COLUMNS_FEATURE } from '@restate/data-access-query';
import {
  useDeleteDeployment,
  useListDeployments,
} from '@restate/data-access-admin-api-hooks';
import { showSuccessNotification } from '@restate/ui-notification';
import { useRestateContext } from '@restate/features-restate-context';
import { ONBOARDING_QUERY_PARAM } from '@restate/util-feature-flag';
import { TruncateWithTooltip } from '@restate/ui-tooltip';
import { Callout } from '@restate/ui-callout';
import { Link } from '@restate/ui-link';
import { deploymentHref } from '@restate/util-panel';
import { useBreadcrumbs } from '@restate/ui-breadcrumbs';
import { deploymentName } from './deploymentLabel';
import { useSupportsDeploymentVersions } from './useSupportsDeploymentVersions';
import { VersionId } from './VersionId';
import { formatList } from '@restate/util-intl';

export function useDeploymentAffinityWarning(count = 1) {
  const supportsVersions = useSupportsDeploymentVersions();
  const features = useFeatures();
  if (!supportsVersions && !features.has(INVOCATION_AFFINITY_COLUMNS_FEATURE)) {
    return null;
  }
  return count === 1
    ? 'Invocations that require or prefer this deployment may never start'
    : 'Invocations that require or prefer one of these deployments may never start';
}

export function DeleteDeployment() {
  const formId = useId();
  const [searchParams, setSearchParams] = useSearchParams();
  const deploymentId = searchParams.get(DELETE_DEPLOYMENT_QUERY_PARAM);
  const { data, refetch } = useListDeployments();
  const deployment = deploymentId
    ? data?.deployments.get(deploymentId)
    : undefined;

  const [deploymentEndpoint, setDeploymentEndpoint] = useState(
    getEndpoint(deployment),
  );
  const { OnboardingGuide, baseUrl, tunnel } = useRestateContext();
  const affinityWarning = useDeploymentAffinityWarning();
  const versionId = deployment?.version_id ?? undefined;
  const nextLatest = new Map<string, string[]>();
  const leftEmpty: string[] = [];
  for (const { name } of deployment?.services ?? []) {
    const serviceData = data?.services.get(name);
    if (!serviceData || serviceData.latestDeploymentId !== deploymentId) {
      continue;
    }
    const nextId = serviceData.sortedRevisions
      .flatMap((revision) => serviceData.deployments[revision] ?? [])
      .find((id) => id !== deploymentId);
    if (!nextId) {
      leftEmpty.push(name);
      continue;
    }
    nextLatest.set(nextId, [...(nextLatest.get(nextId) ?? []), name]);
  }
  const location = useLocation();
  const navigate = useNavigate();
  const [origin] = useBreadcrumbs();

  if (
    deployment &&
    (!deploymentEndpoint || deploymentEndpoint !== getEndpoint(deployment))
  ) {
    setDeploymentEndpoint(getEndpoint(deployment));
  }
  const { mutate, isPending, error } = useDeleteDeployment(
    String(deploymentId),
    {
      onSuccess(data, variables) {
        const isOnDeletedDeployment =
          location.pathname ===
          deploymentHref(baseUrl, { deployment: String(deploymentId) });
        if (isOnDeletedDeployment) {
          navigate(
            origin?.kind === 'list' ? origin.href : `${baseUrl}/deployments`,
            { replace: true },
          );
        } else {
          setSearchParams(
            (old) => {
              old.delete(DELETE_DEPLOYMENT_QUERY_PARAM);
              old.delete(ONBOARDING_QUERY_PARAM);
              return old;
            },
            { preventScrollReset: true },
          );
        }
        showSuccessNotification(
          <>
            <code>{variables.parameters?.path.deployment}</code> has been
            successfully deleted.
          </>,
        );
        refetch();
      },
    },
  );

  const submitHandler = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    mutate({
      parameters: {
        path: { deployment: String(deploymentId) },
        query: { force: true },
      },
    });
  };

  return (
    <QueryDialog query={DELETE_DEPLOYMENT_QUERY_PARAM}>
      <DialogContent className="max-w-lg">
        <div className="flex flex-col gap-2">
          <DialogTitle>Confirm Deployment deletion</DialogTitle>
          <p className="text-sm text-muted">
            Are you sure you want to delete this deployment?
            <code className="my-1 flex w-fit max-w-full items-center gap-1 rounded-md bg-danger-subtle p-0.5 text-danger-strong ring-danger/10">
              {versionId && (
                <>
                  <VersionId value={versionId} />
                  <span>·</span>
                </>
              )}
              <TruncateWithTooltip containerClassName="max-w-1/2 min-w-0 shrink-0 only:max-w-full">
                {deploymentEndpoint}
              </TruncateWithTooltip>
            </code>
          </p>
          {(versionId ||
            nextLatest.size > 0 ||
            leftEmpty.length > 0 ||
            affinityWarning) && (
            <ul className="mt-2 flex list-disc flex-col gap-1 pl-5 text-sm wrap-anywhere text-muted">
              {versionId && (
                <li>
                  Requests with{' '}
                  <code className="wrap-anywhere">
                    <span className="whitespace-nowrap">
                      x-restate-deployment-version:
                    </span>{' '}
                    {versionId}
                  </code>{' '}
                  will fail with 404
                </li>
              )}
              {Array.from(nextLatest).map(([nextId, services]) => (
                <li key={nextId}>
                  <span className="font-medium text-secondary">
                    {deploymentName(data?.deployments.get(nextId), tunnel) ??
                      nextId}
                  </span>{' '}
                  becomes the latest for {formatList([...services].sort())},
                  because it has the highest revision
                </li>
              ))}
              {leftEmpty.length > 0 && (
                <li>
                  {formatList(leftEmpty)}{' '}
                  {leftEmpty.length === 1 ? 'has' : 'have'} no other deployment
                  and will be removed
                </li>
              )}
              {affinityWarning && <li>{affinityWarning}</li>}
            </ul>
          )}
          <Callout intent="warning" className="mt-4">
            This might break in-flight invocations, use with{' '}
            <span className="font-medium">caution</span>.{' '}
            <Link
              rel="noopener noreferrer"
              target="_blank"
              href="https://docs.restate.dev/services/versioning#removing-a-service"
              intent="warning"
            >
              Learn more…
            </Link>
          </Callout>
          <Form
            id={formId}
            method="DELETE"
            action={`/deployments/${deploymentId}`}
            onSubmit={submitHandler}
          >
            <p className="mt-2 text-sm text-muted">
              Please confirm to proceed or close to keep the Deployment.
            </p>
            <FormFieldInput
              autoFocus
              required
              pattern="delete"
              name="confirm"
              className="mt-2"
              placeholder='Type "delete" to confirm'
              errorMessage={(errors) => {
                const isMisMatch =
                  errors.validationDetails.patternMismatch &&
                  !errors.validationDetails.valueMissing;
                if (isMisMatch) {
                  return 'Type "delete" to confirm';
                }
                return errors.validationErrors;
              }}
            />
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
                      Close
                    </Button>
                  </DialogClose>
                  <SubmitButton
                    variant="destructive"
                    form={formId}
                    className="flex-auto"
                  >
                    Delete
                  </SubmitButton>
                </div>
              </div>
            </DialogFooter>
          </Form>
        </div>
        {OnboardingGuide && <OnboardingGuide stage="delete-deployment" />}
      </DialogContent>
    </QueryDialog>
  );
}
