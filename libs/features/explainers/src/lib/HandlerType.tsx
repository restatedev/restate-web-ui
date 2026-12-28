import { InlineTooltip } from '@restate/ui-tooltip';
import { ComponentProps, PropsWithChildren, ReactNode } from 'react';
import * as adminApi from '@restate/data-access-admin-api-spec';
type HandlerType = Exclude<
  adminApi.components['schemas']['HandlerMetadata']['ty'],
  undefined | null
>;

const TITLES: Record<HandlerType, string> = {
  Exclusive: 'Exclusive',
  Shared: 'Shared',
  Workflow: 'Workflow',
};

const DESCRIPTIONS: Record<HandlerType, ReactNode> = {
  Exclusive: (
    <>
      <p>Has exclusive access to a Virtual Object's state while it executes.</p>
      <ul>
        <li>Only one exclusive handler runs at a time for each key</li>
        <li>Restate queues other invocations of the same key</li>
      </ul>
    </>
  ),
  Shared:
    "Handler that executes concurrently to the others and doesn't have write access to the K/V state",
  Workflow:
    'The workflow handler that executes exactly one time per workflow execution/object',
};

const LEARN_MORE =
  'https://docs.restate.dev/foundations/handlers#handler-behavior';

export function HandlerTypeExplainer({
  children,
  className,
  variant,
  type,
}: PropsWithChildren<{
  className?: string;
  variant?: ComponentProps<typeof InlineTooltip>['variant'];
  type: HandlerType;
}>) {
  return (
    <InlineTooltip
      variant={variant}
      className={className}
      title={TITLES[type]}
      description={DESCRIPTIONS[type]}
      learnMoreHref={LEARN_MORE}
    >
      {children}
    </InlineTooltip>
  );
}
