import {
  useDeploymentDetails,
  useListServices,
} from '@restate/data-access-admin-api-hooks';
import {
  countAttempts,
  type EffectiveRetryPolicy,
  type Invocation,
  resolveRetryPolicy,
} from '@restate/data-access-admin-api-spec';
import { formatNumber } from '@restate/util-intl';

type InvocationWithVqueue = Invocation & {
  vqueue?: { retry_attempts?: number };
};

export function getRetryAttempt(invocation: InvocationWithVqueue) {
  return invocation.vqueue?.retry_attempts ?? invocation.retry_count ?? 0;
}

export function getAttemptCount(invocation: InvocationWithVqueue) {
  return countAttempts({
    starts: invocation.num_attempts,
    retries: invocation.vqueue?.retry_attempts,
    backoffs: invocation.num_errors,
  });
}

export type RetryLimit = {
  failed: string;
  remaining?: number;
  outcome: string;
};

function formatOutcome(policy: EffectiveRetryPolicy) {
  return policy.onMaxAttempts === 'Kill' ? 'then gets killed' : 'then pauses';
}

export function formatRetryMaxAttempts(policy: EffectiveRetryPolicy) {
  return policy.maxAttempts === undefined
    ? 'no attempt limit'
    : `${formatNumber(policy.maxAttempts)} failed attempts, ${formatOutcome(policy)}`;
}

export function getRetryLimit(
  attempt: number,
  policy?: EffectiveRetryPolicy,
): RetryLimit | undefined {
  if (!policy || attempt < 1) {
    return undefined;
  }
  if (policy.maxAttempts === undefined) {
    return {
      failed: `${formatNumber(attempt)} ${attempt === 1 ? 'attempt' : 'attempts'} failed`,
      outcome: 'no limit',
    };
  }
  return {
    failed: `${formatNumber(attempt)} of ${formatNumber(policy.maxAttempts)} attempts failed`,
    remaining: Math.max(0, policy.maxAttempts - attempt),
    outcome: formatOutcome(policy),
  };
}

export function formatRetryLimit(limit: RetryLimit) {
  const left = limit.remaining;
  const remaining =
    left === undefined
      ? undefined
      : `${formatNumber(left)} ${left === 1 ? 'attempt' : 'attempts'} left`;
  return [limit.failed, remaining, limit.outcome].filter(Boolean).join(' · ');
}

export function formatRetryBackoff(policy: EffectiveRetryPolicy) {
  const interval = [policy.initialInterval, policy.maxInterval]
    .filter(Boolean)
    .join(' – ');
  const factor =
    policy.exponentiationFactor === undefined
      ? undefined
      : `×${formatNumber(policy.exponentiationFactor)}`;
  return [interval, factor].filter(Boolean).join(', ');
}

export function useInvocationRetryPolicy(
  invocation: {
    target_service_name?: string;
    target_handler_name?: string;
    pinned_deployment_id?: string;
  },
  { enabled = true }: { enabled?: boolean } = {},
) {
  const deploymentId = invocation.pinned_deployment_id;
  const serviceName = invocation.target_service_name;
  const { data: services } = useListServices();
  const deployment = useDeploymentDetails(deploymentId ?? '', {
    enabled: enabled && Boolean(deploymentId && serviceName),
    staleTime: 60_000,
  });
  if (!enabled || !serviceName) {
    return undefined;
  }
  const service = deploymentId
    ? deployment.data?.services.find(({ name }) => name === serviceName)
    : services.get(serviceName);
  return resolveRetryPolicy(service, invocation.target_handler_name);
}

export function useRetryLimit(
  invocation: InvocationWithVqueue,
  options?: { enabled?: boolean },
) {
  const policy = useInvocationRetryPolicy(invocation, options);
  return getRetryLimit(getRetryAttempt(invocation), policy);
}
