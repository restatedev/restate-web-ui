import { FormEvent, useState } from 'react';
import { useSearchParams } from 'react-router';
import {
  useDrainDeployment,
  useListDeployments,
  usePromoteDeployment,
  useServiceRoutes,
  useTagDeployment,
  useUntagDeployment,
} from '@restate/data-access-admin-api-hooks';
import {
  ConfirmationDialogBody,
  DialogContent,
  QueryDialog,
} from '@restate/ui-dialog';
import { FormFieldCombobox } from '@restate/ui-form-field';
import { IconName } from '@restate/ui-icons';
import { showSuccessNotification } from '@restate/ui-notification';
import { registerTransientQueryParams } from '@restate/util-panel';
import {
  DRAIN_DEPLOYMENT_QUERY_PARAM,
  PROMOTE_DEPLOYMENT_QUERY_PARAM,
  TAG_DEPLOYMENT_QUERY_PARAM,
  UNTAG_DEPLOYMENT_QUERY_PARAM,
  UNTAG_DEPLOYMENT_TAG_QUERY_PARAM,
} from './constants';
import { Deployment } from './Deployment';
import {
  DEPLOYMENT_TAG_DESCRIPTION,
  DEPLOYMENT_TAG_HEADER,
  DeploymentTagBadge,
  isValidDeploymentTag,
} from './DeploymentRoutesBadges';
import { useDeploymentRoutes } from './deploymentRoutes';

registerTransientQueryParams(UNTAG_DEPLOYMENT_TAG_QUERY_PARAM);

function useCloseDialog(...params: string[]) {
  const [, setSearchParams] = useSearchParams();
  return () =>
    setSearchParams(
      (prev) => {
        params.forEach((param) => prev.delete(param));
        return prev;
      },
      { preventScrollReset: true },
    );
}

function DeploymentSummary({ deploymentId }: { deploymentId: string }) {
  return (
    <div className="rounded-xl border bg-subtle px-2 py-1">
      <Deployment deploymentId={deploymentId} showLink={false} />
    </div>
  );
}

function ServiceList({ services }: { services: string[] }) {
  return (
    <span className="font-medium text-secondary">
      {services.map((service, index) => (
        <span key={service}>
          {index > 0 && ', '}
          <code>{service}</code>
        </span>
      ))}
    </span>
  );
}

function useDeploymentServiceNames(deploymentId: string) {
  const { data } = useListDeployments({ refetchOnMount: false });
  return (
    data?.deployments
      .get(deploymentId)
      ?.services.map(({ name }) => name)
      .sort() ?? []
  );
}

function TagDeploymentDialogBody({
  deploymentId,
  onClose,
}: {
  deploymentId: string;
  onClose: VoidFunction;
}) {
  const [tag, setTag] = useState('');
  const { allTags } = useServiceRoutes();
  const { tags } = useDeploymentRoutes(deploymentId);
  const options = allTags
    .filter((existing) => !tags.includes(existing))
    .map((existing) => ({ id: existing }));
  const isValid = isValidDeploymentTag(tag);
  const { mutate, isPending, error } = useTagDeployment(deploymentId, {
    onSuccess(_, variables) {
      onClose();
      showSuccessNotification(
        <>
          Deployment tag <code>{variables.parameters?.path.tag}</code> now
          routes to this deployment.
        </>,
      );
    },
  });

  const submitHandler = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!isValid) return;
    mutate({ parameters: { path: { deployment: deploymentId, tag } } });
  };

  return (
    <ConfirmationDialogBody
      title="Add deployment tag"
      icon={IconName.Tag}
      description={
        <>
          <p>
            Requests with the header{' '}
            <code>
              {DEPLOYMENT_TAG_HEADER}: {tag || '<tag>'}
            </code>{' '}
            start their invocations on this deployment, for all its services.
            Invocations without a tag keep going where they go today.
          </p>
          <DeploymentSummary deploymentId={deploymentId} />
        </>
      }
      submitText="Add tag"
      closeText="Cancel"
      autoFocusClose={false}
      formMethod="PUT"
      onSubmit={submitHandler}
      isPending={isPending}
      isSubmitDisabled={!isValid}
      error={error}
    >
      <FormFieldCombobox
        label="Deployment tag"
        placeholder="e.g. canary"
        required
        allowsCustomValue
        pattern="[A-Za-z0-9._\-]{1,63}"
        options={options}
        value={tag}
        onChange={setTag}
        renderEmptyState={() => (
          <p className="px-2 py-1 text-xs text-muted">
            {DEPLOYMENT_TAG_DESCRIPTION}
          </p>
        )}
        errorMessage={(errors) =>
          errors.validationDetails.patternMismatch
            ? `Use ${DEPLOYMENT_TAG_DESCRIPTION}`
            : errors.validationErrors
        }
      />
      {tags.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-1 text-xs text-muted">
          Current tags:
          {tags.map((existing) => (
            <DeploymentTagBadge key={existing} tag={existing} />
          ))}
        </div>
      )}
    </ConfirmationDialogBody>
  );
}

export function TagDeploymentDialog() {
  const [searchParams] = useSearchParams();
  const deploymentId = searchParams.get(TAG_DEPLOYMENT_QUERY_PARAM);
  const close = useCloseDialog(TAG_DEPLOYMENT_QUERY_PARAM);

  return (
    <QueryDialog query={TAG_DEPLOYMENT_QUERY_PARAM}>
      <DialogContent className="max-w-lg">
        {deploymentId && (
          <TagDeploymentDialogBody
            key={deploymentId}
            deploymentId={deploymentId}
            onClose={close}
          />
        )}
      </DialogContent>
    </QueryDialog>
  );
}

function PromoteDeploymentDialogBody({
  deploymentId,
  onClose,
}: {
  deploymentId: string;
  onClose: VoidFunction;
}) {
  const services = useDeploymentServiceNames(deploymentId);
  const { tags } = useDeploymentRoutes(deploymentId);
  const { mutate, isPending, error } = usePromoteDeployment(deploymentId, {
    onSuccess() {
      onClose();
      showSuccessNotification(
        <>
          The deployment now receives the invocations without a deployment tag.
        </>,
      );
    },
  });

  return (
    <ConfirmationDialogBody
      title="Promote deployment"
      icon={IconName.ArrowUp}
      description={
        <>
          <p>
            New invocations without a deployment tag of{' '}
            {services.length > 0 ? (
              <ServiceList services={services} />
            ) : (
              'all its services'
            )}{' '}
            start on this deployment.
            {tags.length > 0 &&
              ' Its deployment tags keep routing to it, so there is no gap.'}{' '}
            Invocations in flight keep running where they started.
          </p>
          <DeploymentSummary deploymentId={deploymentId} />
        </>
      }
      submitText="Promote"
      closeText="Cancel"
      autoFocusClose={false}
      formMethod="POST"
      onSubmit={(event) => {
        event.preventDefault();
        mutate({ parameters: { path: { deployment: deploymentId } } });
      }}
      isPending={isPending}
      error={error}
    />
  );
}

export function PromoteDeploymentDialog() {
  const [searchParams] = useSearchParams();
  const deploymentId = searchParams.get(PROMOTE_DEPLOYMENT_QUERY_PARAM);
  const close = useCloseDialog(PROMOTE_DEPLOYMENT_QUERY_PARAM);

  return (
    <QueryDialog query={PROMOTE_DEPLOYMENT_QUERY_PARAM}>
      <DialogContent className="max-w-lg">
        {deploymentId && (
          <PromoteDeploymentDialogBody
            key={deploymentId}
            deploymentId={deploymentId}
            onClose={close}
          />
        )}
      </DialogContent>
    </QueryDialog>
  );
}

function DrainDeploymentDialogBody({
  deploymentId,
  onClose,
}: {
  deploymentId: string;
  onClose: VoidFunction;
}) {
  const { defaultServices } = useDeploymentRoutes(deploymentId);
  const { mutate, isPending, error } = useDrainDeployment(deploymentId, {
    onSuccess() {
      onClose();
      showSuccessNotification(
        <>
          The deployment is draining. Delete it once its invocations in flight
          finish.
        </>,
      );
    },
  });

  return (
    <ConfirmationDialogBody
      title="Drain deployment"
      icon={IconName.CircleStop}
      iconClassName="text-warning-subtle"
      description={
        <>
          <p>
            New invocations, with or without a deployment tag, stop being routed
            to this deployment. Its invocations in flight keep running on it
            until they finish.
          </p>
          <DeploymentSummary deploymentId={deploymentId} />
        </>
      }
      alertIntent={defaultServices.length > 0 ? 'warning' : undefined}
      alertContent={
        defaultServices.length > 0 ? (
          <>
            <ServiceList services={defaultServices} /> will have no deployment
            for new invocations without a deployment tag until another
            deployment is promoted or registered.
          </>
        ) : undefined
      }
      submitText="Drain"
      submitVariant="destructive"
      closeText="Cancel"
      formMethod="POST"
      onSubmit={(event) => {
        event.preventDefault();
        mutate({ parameters: { path: { deployment: deploymentId } } });
      }}
      isPending={isPending}
      error={error}
    />
  );
}

export function DrainDeploymentDialog() {
  const [searchParams] = useSearchParams();
  const deploymentId = searchParams.get(DRAIN_DEPLOYMENT_QUERY_PARAM);
  const close = useCloseDialog(DRAIN_DEPLOYMENT_QUERY_PARAM);

  return (
    <QueryDialog query={DRAIN_DEPLOYMENT_QUERY_PARAM}>
      <DialogContent className="max-w-lg">
        {deploymentId && (
          <DrainDeploymentDialogBody
            key={deploymentId}
            deploymentId={deploymentId}
            onClose={close}
          />
        )}
      </DialogContent>
    </QueryDialog>
  );
}

function UntagDeploymentDialogBody({
  deploymentId,
  tag,
  onClose,
}: {
  deploymentId: string;
  tag: string;
  onClose: VoidFunction;
}) {
  const { tags, servesDefault } = useDeploymentRoutes(deploymentId);
  const isLastRoute = !servesDefault && tags.length === 1 && tags[0] === tag;
  const { mutate, isPending, error } = useUntagDeployment(deploymentId, {
    onSuccess() {
      onClose();
      showSuccessNotification(
        <>
          Deployment tag <code>{tag}</code> no longer routes to this deployment.
        </>,
      );
    },
  });

  return (
    <ConfirmationDialogBody
      title="Remove deployment tag"
      icon={IconName.Tag}
      description={
        <>
          <p>
            New invocations with the deployment tag{' '}
            <DeploymentTagBadge tag={tag} /> stop being routed to this
            deployment. Its invocations in flight keep running on it.
          </p>
          <DeploymentSummary deploymentId={deploymentId} />
        </>
      }
      alertIntent={isLastRoute ? 'warning' : undefined}
      alertContent={
        isLastRoute
          ? 'This is the last route to this deployment, so it starts draining.'
          : undefined
      }
      submitText="Remove tag"
      submitVariant="destructive"
      closeText="Cancel"
      formMethod="DELETE"
      onSubmit={(event) => {
        event.preventDefault();
        mutate({ parameters: { path: { deployment: deploymentId, tag } } });
      }}
      isPending={isPending}
      error={error}
    />
  );
}

export function UntagDeploymentDialog() {
  const [searchParams] = useSearchParams();
  const deploymentId = searchParams.get(UNTAG_DEPLOYMENT_QUERY_PARAM);
  const tag = searchParams.get(UNTAG_DEPLOYMENT_TAG_QUERY_PARAM);
  const close = useCloseDialog(
    UNTAG_DEPLOYMENT_QUERY_PARAM,
    UNTAG_DEPLOYMENT_TAG_QUERY_PARAM,
  );

  return (
    <QueryDialog
      query={UNTAG_DEPLOYMENT_QUERY_PARAM}
      onCloseQueryParam={(prev) => {
        prev.delete(UNTAG_DEPLOYMENT_TAG_QUERY_PARAM);
        return prev;
      }}
    >
      <DialogContent className="max-w-lg">
        {deploymentId && tag && (
          <UntagDeploymentDialogBody
            key={`${deploymentId}-${tag}`}
            deploymentId={deploymentId}
            tag={tag}
            onClose={close}
          />
        )}
      </DialogContent>
    </QueryDialog>
  );
}

export function DeploymentRoutingDialogs() {
  return (
    <>
      <TagDeploymentDialog />
      <UntagDeploymentDialog />
      <PromoteDeploymentDialog />
      <DrainDeploymentDialog />
    </>
  );
}
