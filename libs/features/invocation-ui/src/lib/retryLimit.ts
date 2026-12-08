import { useListServices } from '@restate/data-access-admin-api-hooks';
import {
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

export function countAttempts({
  starts = 0,
  retries = 0,
  backoffs = 0,
}: {
  starts?: number;
  retries?: number;
  backoffs?: number;
}) {
  return starts + Math.max(0, retries - backoffs);
}

export function getAttemptCount(invocation: InvocationWithVqueue) {
  return countAttempts({
    starts: invocation.num_attempts,
    retries: invocation.vqueue?.retry_attempts,
    backoffs: invocation.num_errors,
  });
}

export type RetryLimit = { failed: string; outcome: string };

function formatOutcome(policy: EffectiveRetryPolicy) {
  return policy.onMaxAttempts === 'Kill' ? 'then gets killed' : 'then pauses';
}

export function formatRetryMaxAttempts(policy: EffectiveRetryPolicy) {
  return policy.maxAttempts === undefined
    ? 'no attempt limit'
    : `${formatNumber(policy.maxAttempts)} attempts, ${formatOutcome(policy)}`;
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
    outcome: formatOutcome(policy),
  };
}

export function formatRetryLimit(limit: RetryLimit) {
  return `${limit.failed} · ${limit.outcome}`;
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

export function useInvocationRetryPolicy(invocation: {
  target_service_name?: string;
  target_handler_name?: string;
}) {
  const { data: services } = useListServices();
  return invocation.target_service_name
    ? resolveRetryPolicy(
        services.get(invocation.target_service_name),
        invocation.target_handler_name,
      )
    : undefined;
}

export function useRetryLimit(invocation: InvocationWithVqueue) {
  const policy = useInvocationRetryPolicy(invocation);
  return getRetryLimit(getRetryAttempt(invocation), policy);
}
