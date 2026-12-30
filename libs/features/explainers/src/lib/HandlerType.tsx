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
      <p>Has exclusive access to a Virtual Object's state.</p>
      <p>Only one runs at a time per key. Restate queues the others.</p>
    </>
  ),
  Shared:
    'Runs at the same time as other handlers. It can read the state but not change it.',
  Workflow: 'Runs exactly once per workflow ID.',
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
