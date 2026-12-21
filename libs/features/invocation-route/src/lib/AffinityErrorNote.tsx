import type { Invocation } from '@restate/data-access-admin-api-spec';
import { useDeploymentDetails } from '@restate/data-access-admin-api-hooks';
import { AffinityDeploymentLink } from './AffinityDeploymentLink';
import type { InvocationAffinity } from './affinity';

export function AffinityErrorNote({
  invocation,
  affinity,
}: {
  invocation: Invocation;
  affinity: InvocationAffinity;
}) {
  const { data } = useDeploymentDetails(affinity.deploymentId, {
    refetchOnMount: false,
  });
  const target = `${invocation.target_service_name}/${invocation.target_handler_name}`;
  const servesHandler = data
    ? Boolean(
        data.services
          .find(({ name }) => name === invocation.target_service_name)
          ?.handlers.some(
            ({ name }) => name === invocation.target_handler_name,
          ),
      )
    : undefined;
  const reason =
    servesHandler === undefined
      ? undefined
      : servesHandler
        ? "its SDK doesn't support a compatible service protocol version"
        : `that deployment doesn't serve ${target}`;

  return (
    <p className="pl-7 text-sm text-danger-strong">
      <span className="font-semibold">
        Must run on{' '}
        <AffinityDeploymentLink
          deploymentId={affinity.deploymentId}
          intent="danger"
        />
        :
      </span>{' '}
      {affinity.source === 'header' &&
        `it was sent with the version header${reason ? `, but ${reason}` : ''}. Send it again with the version header of a deployment that serves this handler, or without the header to run it on the latest.`}
      {affinity.source === 'caller' &&
        `its caller runs there with required affinity${reason ? `, but ${reason}` : ''}. Use preferred affinity in the caller's service to fall back to the latest deployment.`}
      {!affinity.source &&
        reason &&
        `${reason.charAt(0).toUpperCase()}${reason.slice(1)}.`}
    </p>
  );
}
