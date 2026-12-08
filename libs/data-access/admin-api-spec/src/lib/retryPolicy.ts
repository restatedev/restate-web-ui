import type { components } from './index.js';

type ServicePolicy = components['schemas']['ServiceRetryPolicyMetadata'];
type HandlerPolicy = components['schemas']['HandlerRetryPolicyMetadata'];
type OnMaxAttempts = components['schemas']['OnMaxAttempts'];

export type EffectiveRetryPolicy = {
  initialInterval?: string;
  maxInterval?: string;
  exponentiationFactor?: number;
  maxAttempts?: number;
  onMaxAttempts: OnMaxAttempts;
};

export function resolveRetryPolicy(
  service?: {
    retry_policy?: ServicePolicy;
    handlers?: { name: string; retry_policy?: HandlerPolicy }[];
  },
  handlerName?: string,
): EffectiveRetryPolicy | undefined {
  const servicePolicy = service?.retry_policy;
  if (!servicePolicy) {
    return undefined;
  }
  const handlerPolicy = service.handlers?.find(
    ({ name }) => name === handlerName,
  )?.retry_policy;

  return {
    initialInterval:
      handlerPolicy?.initial_interval ?? servicePolicy.initial_interval,
    maxInterval:
      handlerPolicy?.max_interval ?? servicePolicy.max_interval ?? undefined,
    exponentiationFactor:
      handlerPolicy?.exponentiation_factor ??
      servicePolicy.exponentiation_factor,
    maxAttempts:
      handlerPolicy?.max_attempts ?? servicePolicy.max_attempts ?? undefined,
    onMaxAttempts:
      handlerPolicy?.on_max_attempts ??
      servicePolicy.on_max_attempts ??
      'Pause',
  };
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
