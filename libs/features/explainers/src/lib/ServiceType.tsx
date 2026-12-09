import { InlineTooltip } from '@restate/ui-tooltip';
import { ComponentProps, PropsWithChildren } from 'react';
import type { Handler, ServiceType } from '@restate/data-access-admin-api-spec';

export type ServiceKind = ServiceType | 'SessionObject';

export const SERVICE_TYPE_LABELS: Record<ServiceKind, string> = {
  Service: 'Basic Service',
  VirtualObject: 'Virtual Object',
  Workflow: 'Workflow',
  SessionObject: 'Session Object',
};

export function serviceKind(service: {
  ty: ServiceType;
  handlers?: readonly Pick<Handler, 'protocol_family'>[];
}): ServiceKind {
  return service.ty === 'VirtualObject' &&
    service.handlers?.some(
      (handler) => handler.protocol_family === 'ExplicitRecovery',
    )
    ? 'SessionObject'
    : service.ty;
}

const DESCRIPTIONS: Record<ServiceKind, string> = {
  Service:
    'Basic Services group handlers into callable units that run to completion with Durable Execution. They scale horizontally with high concurrency and have no shared state, making them ideal for API calls, sagas, background jobs, parallel tasks, and ETL operations.',
  VirtualObject:
    'Virtual Objects are stateful entities identified by a unique key. They use Durable Execution, retain key/value state across requests, and scale consistently by allowing only one writer per key while supporting concurrent reads and execution across different keys.',
  Workflow:
    'Workflows orchestrate multi-step processes with guaranteed once per ID execution. The run handler executes exactly once per workflow ID, while other handlers can run concurrently to signal, query state, or wait for events, making workflows ideal for approvals, onboarding, multi-step transactions, and complex orchestration.',
  SessionObject:
    'Session Objects are Virtual Objects whose handlers run on the explicit recovery protocol. There is no journal replay: every attempt runs the handler from its first line, and it recovers its progress from the state it keeps per key.',
};

const LEARN_MORE: Partial<Record<ServiceKind, string>> = {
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
  type?: ServiceKind;
}>) {
  if (!type) {
    return children;
  }
  return (
    <InlineTooltip
      variant={variant}
      className={className}
      title={SERVICE_TYPE_LABELS[type]}
      description={<p>{DESCRIPTIONS[type]}</p>}
      learnMoreHref={LEARN_MORE[type]}
    >
      {children}
    </InlineTooltip>
  );
}
