import { InlineTooltip } from '@restate/ui-tooltip';
import { ComponentProps, PropsWithChildren } from 'react';
import type { ServiceType } from '@restate/data-access-admin-api-spec';

export const SERVICE_TYPE_LABELS: Record<ServiceType, string> = {
  Service: 'Basic Service',
  VirtualObject: 'Virtual Object',
  Workflow: 'Workflow',
};

const DESCRIPTIONS: Record<ServiceType, string> = {
  Service:
    'Basic Services group handlers into callable units that run to completion with Durable Execution. They scale horizontally with high concurrency and have no shared state, making them ideal for API calls, sagas, background jobs, parallel tasks, and ETL operations.',
  VirtualObject:
    'Virtual Objects are stateful entities identified by a unique key. They use Durable Execution, retain key/value state across requests, and scale consistently by allowing only one writer per key while supporting concurrent reads and execution across different keys.',
  Workflow:
    'Workflows orchestrate multi-step processes with guaranteed once per ID execution. The run handler executes exactly once per workflow ID, while other handlers can run concurrently to signal, query state, or wait for events, making workflows ideal for approvals, onboarding, multi-step transactions, and complex orchestration.',
};

const SESSION_OBJECT_DESCRIPTION =
  'Session Objects are Virtual Objects built with the sessions SDK. Each key keeps its own SQLite database. One invocation per key changes it at a time, and every invocation runs in attempts made of steps and commits.';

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
  isSessionObject = false,
}: PropsWithChildren<{
  className?: string;
  variant?: ComponentProps<typeof InlineTooltip>['variant'];
  type?: ServiceType;
  isSessionObject?: boolean;
}>) {
  if (!type) {
    return children;
  }
  return (
    <InlineTooltip
      variant={variant}
      className={className}
      title={isSessionObject ? 'Session Object' : SERVICE_TYPE_LABELS[type]}
      description={
        <p>
          {isSessionObject ? SESSION_OBJECT_DESCRIPTION : DESCRIPTIONS[type]}
        </p>
      }
      {...(!isSessionObject && { learnMoreHref: LEARN_MORE[type] })}
    >
      {children}
    </InlineTooltip>
  );
}
