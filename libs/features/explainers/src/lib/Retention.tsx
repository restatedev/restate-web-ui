import { InlineTooltip } from '@restate/ui-tooltip';
import { ComponentProps, PropsWithChildren } from 'react';

export function RetentionExplainer({
  children,
  variant,
  className,
}: PropsWithChildren<{
  variant?: ComponentProps<typeof InlineTooltip>['variant'];
  className?: string;
}>) {
  return (
    <InlineTooltip
      variant={variant}
      title="Retention"
      description={
        <p>
          How long Restate keeps an invocation after it completes. Set it per
          service in the SDK.
        </p>
      }
      className={className}
      learnMoreHref="https://docs.restate.dev/services/configuration#retention-of-completed-invocations"
    >
      {children}
    </InlineTooltip>
  );
}
