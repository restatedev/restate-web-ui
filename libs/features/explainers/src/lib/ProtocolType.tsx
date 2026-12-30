import { InlineTooltip } from '@restate/ui-tooltip';
import { ComponentProps, PropsWithChildren } from 'react';

export function ProtocolTypeExplainer({
  children,
  variant,
  className,
}: PropsWithChildren<{
  variant?: ComponentProps<typeof InlineTooltip>['variant'];
  className?: string;
}>) {
  return (
    <InlineTooltip
      title="Protocol type"
      variant={variant}
      className={className}
      description={
        <>
          <p>A service and Restate can communicate in two ways:</p>
          <ul>
            <li>
              <strong>Request/Response:</strong> the SDK ends the HTTP request
              at each suspension point, and Restate invokes the service again
              when there is more to do.
            </li>
            <li>
              <strong>Bidirectional:</strong> Restate and the service stream
              messages both ways over one connection, which reduces latency.
            </li>
          </ul>
        </>
      }
      learnMoreHref="https://docs.restate.dev/guides/request-lifecycle#request-response-deployment-targets"
    >
      {children}
    </InlineTooltip>
  );
}
