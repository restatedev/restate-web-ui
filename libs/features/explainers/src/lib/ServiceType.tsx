import { InlineTooltip } from '@restate/ui-tooltip';
import { ComponentProps, PropsWithChildren, ReactNode } from 'react';
import type { ServiceType } from '@restate/data-access-admin-api-spec';

export const SERVICE_TYPE_LABELS: Record<ServiceType, string> = {
  Service: 'Basic Service',
  VirtualObject: 'Virtual Object',
  Workflow: 'Workflow',
};

const DESCRIPTIONS: Record<ServiceType, ReactNode> = {
  Service: (
    <>
      <p>
        Handlers grouped into callable units that run to completion with Durable
        Execution. They scale horizontally with high concurrency and have no
        shared state.
      </p>
      <p>
        Good for API calls, sagas, background jobs, parallel tasks and ETL
        operations.
      </p>
    </>
  ),
  VirtualObject: (
    <>
      <p>
        Stateful entities, each identified by a unique key, that use Durable
        Execution.
      </p>
      <ul>
        <li>Keeps key/value state across requests</li>
        <li>Allows one writer per key at a time</li>
        <li>Runs reads and different keys concurrently</li>
      </ul>
    </>
  ),
  Workflow: (
    <>
      <p>
        Multi-step processes whose run handler executes exactly once per ID.
        Other handlers run concurrently to signal, query state or wait for
        events.
      </p>
      <p>
        Good for approvals, onboarding, multi-step transactions and complex
        orchestration.
      </p>
    </>
  ),
};

const LEARN_MORE: Record<ServiceType, string> = {
  Service: 'https://docs.restate.dev/foundations/services#basic-service',
  VirtualObject: 'https://docs.restate.dev/foundations/services#virtual-object',
  Workflow: 'https://docs.restate.dev/foundations/services#workflow',
};
export function ServiceTypeExplainer({
  children,
  className,
  variant,
  type,
}: PropsWithChildren<{
  className?: string;
  variant?: ComponentProps<typeof InlineTooltip>['variant'];
  type?: ServiceType;
}>) {
  if (!type) {
    return children;
  }
  return (
    <InlineTooltip
      variant={variant}
      className={className}
      title={SERVICE_TYPE_LABELS[type]}
      description={DESCRIPTIONS[type]}
      learnMoreHref={LEARN_MORE[type]}
    >
      {children}
    </InlineTooltip>
  );
}
