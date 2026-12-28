import { InlineTooltip } from '@restate/ui-tooltip';
import { PropsWithChildren } from 'react';

export function ServiceExplainer({ children }: PropsWithChildren<unknown>) {
  return (
    <InlineTooltip
      title="Service"
      description={
        <>
          <p>
            Your business logic lives in <strong>services</strong>: regular
            applications that embed the Restate SDK.
          </p>
          <p>
            Services contain handlers (durable functions) that process requests
            and execute business logic.
          </p>
        </>
      }
      learnMoreHref="https://docs.restate.dev/foundations/services"
    >
      {children}
    </InlineTooltip>
  );
}
