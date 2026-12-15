import {
  DialogClose,
  DialogContent,
  DialogFooter,
  QueryDialog,
  DialogTitle,
} from '@restate/ui-dialog';
import {
  DELETE_DEPLOYMENT_QUERY_PARAM,
  DRAIN_DEPLOYMENT_QUERY_PARAM,
} from './constants';
import { Form, useLocation, useNavigate, useSearchParams } from 'react-router';
import { Button, SubmitButton } from '@restate/ui-button';
import { ErrorBanner } from '@restate/ui-error';
import { FormFieldCheckbox, FormFieldInput } from '@restate/ui-form-field';
import { FormEvent, useId, useState } from 'react';
import { getEndpoint } from '@restate/data-access-admin-api-spec';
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
import {
  useDeploymentLifecycleStatus,
  useDeploymentRoutes,
} from './deploymentRoutes';
import { DeploymentRoutesBadges } from './DeploymentRoutesBadges';
import {
  DeploymentStatusBadge,
  DRAINING_DESCRIPTION,
} from './DeploymentStatusBadge';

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
  const {
    OnboardingGuide,
    baseUrl,
    supportsSafeDeploymentDelete,
    supportsDeploymentTags,
  } = useRestateContext();
  const location = useLocation();
  const navigate = useNavigate();
  const getLifecycleStatus = useDeploymentLifecycleStatus({
    enabled: Boolean(deploymentId),
  });
  const routes = useDeploymentRoutes(deploymentId ?? undefined);
  const status = deploymentId ? getLifecycleStatus(deploymentId) : 'active';
  const [isForced, setIsForced] = useState(false);
  const isSafeDelete = supportsSafeDeploymentDelete && status === 'drained';
  const requiresForce = supportsSafeDeploymentDelete && !isSafeDelete;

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
          navigate(`${baseUrl}/deployments`, { replace: true });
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
    if (requiresForce && !isForced) return;

    mutate({
      parameters: {
        path: { deployment: String(deploymentId) },
        query: { force: !isSafeDelete },
      },
    });
  };

  const endpoint = (
    <code className="my-1 block max-w-fit rounded-md bg-danger-subtle p-0.5 text-danger-strong ring-danger/10">
      <TruncateWithTooltip>{deploymentEndpoint}</TruncateWithTooltip>
    </code>
  );
  const confirmInput = (
    <FormFieldInput
      autoFocus={!requiresForce}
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
  );

  return (
    <QueryDialog
      query={DELETE_DEPLOYMENT_QUERY_PARAM}
      onClose={() => setIsForced(false)}
    >
      <DialogContent className="max-w-lg">
        <div className="flex flex-col gap-2">
          <DialogTitle>Delete deployment</DialogTitle>
          {isSafeDelete ? (
            <p className="text-sm text-muted">
              This drained deployment no longer receives new invocations and has
              none in flight. Deleting it removes its registration from Restate.
              This can&apos;t be undone.
              {endpoint}
            </p>
          ) : requiresForce ? (
            <>
              <p className="text-sm text-muted">
                This deployment can&apos;t be deleted safely yet.
                {endpoint}
              </p>
              <Callout
                intent="warning"
                title={
                  status === 'active'
                    ? 'New invocations are still routed here'
                    : 'Invocations are still in flight'
                }
              >
                <div className="flex flex-col items-start gap-1.5">
                  <DeploymentStatusBadge status={status} />
                  {status === 'active' ? (
                    <>
                      {routes.isRouted && (
                        <DeploymentRoutesBadges
                          servesDefault={routes.servesDefault}
                          tags={routes.tags}
                          maxVisible={4}
                        />
                      )}
                      <span>
                        {supportsDeploymentTags
                          ? 'Drain it first, then delete it once its invocations in flight finish.'
                          : 'Register a newer deployment of its services first, then delete it once its invocations in flight finish.'}
                      </span>
                      {supportsDeploymentTags && (
                        <Button
                          variant="secondary"
                          size="xs"
                          onClick={() =>
                            setSearchParams(
                              (prev) => {
                                prev.delete(DELETE_DEPLOYMENT_QUERY_PARAM);
                                prev.set(
                                  DRAIN_DEPLOYMENT_QUERY_PARAM,
                                  String(deploymentId),
                                );
                                return prev;
                              },
                              { preventScrollReset: true },
                            )
                          }
                        >
                          Drain deployment
                        </Button>
                      )}
                    </>
                  ) : (
                    <span>{DRAINING_DESCRIPTION}</span>
                  )}
                </div>
              </Callout>
            </>
          ) : (
            <>
              <p className="text-sm text-muted">
                Are you sure you want to delete this deployment?
                {endpoint}
              </p>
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
            </>
          )}
          <Form
            id={formId}
            method="DELETE"
            action={`/deployments/${deploymentId}`}
            onSubmit={submitHandler}
          >
            {isSafeDelete ? null : requiresForce ? (
              <>
                <FormFieldCheckbox
                  name="force"
                  className="mt-2"
                  checked={isForced}
                  onChange={setIsForced}
                >
                  <span className="text-sm text-secondary">
                    Force delete. This might break in-flight invocations.
                  </span>
                </FormFieldCheckbox>
                {isForced && confirmInput}
              </>
            ) : (
              <>
                <p className="mt-2 text-sm text-muted">
                  Please confirm to proceed or close to keep the Deployment.
                </p>
                {confirmInput}
              </>
            )}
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
                    disabled={requiresForce && !isForced}
                    autoFocus={isSafeDelete}
                  >
                    {requiresForce ? 'Force delete' : 'Delete'}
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
