import type { Invocation } from '@restate/data-access-admin-api-spec';

export interface InvocationAffinity {
  policy: 'preferred' | 'required';
  deploymentId: string;
  source?: 'header' | 'caller';
}

const AFFINITY_FAILURE = /must run on deployment (dp_[0-9A-Za-z]+)/;

export function getInvocationAffinity(
  invocation?: Pick<
    Invocation,
    'affinity_policy' | 'affinity_deployment_id' | 'invoked_by'
  >,
): InvocationAffinity | undefined {
  const policy = invocation?.affinity_policy;
  const deploymentId = invocation?.affinity_deployment_id;
  if (!deploymentId || (policy !== 'preferred' && policy !== 'required')) {
    return undefined;
  }
  const source =
    invocation?.invoked_by === 'ingress'
      ? 'header'
      : invocation?.invoked_by === 'service'
        ? 'caller'
        : undefined;
  return { policy, deploymentId, source };
}

export function getAffinityFailure(
  invocation?: Pick<
    Invocation,
    | 'affinity_policy'
    | 'affinity_deployment_id'
    | 'invoked_by'
    | 'last_failure'
    | 'completion_failure'
    | 'pinned_deployment_id'
    | 'last_attempt_deployment_id'
  >,
): InvocationAffinity | undefined {
  const affinity = getInvocationAffinity(invocation);
  if (
    affinity?.policy !== 'required' ||
    invocation?.pinned_deployment_id === affinity.deploymentId ||
    invocation?.last_attempt_deployment_id === affinity.deploymentId
  ) {
    return undefined;
  }
  const message = invocation?.last_failure ?? invocation?.completion_failure;
  const failedOn = message?.match(AFFINITY_FAILURE)?.[1];
  return failedOn === affinity.deploymentId ? affinity : undefined;
}
