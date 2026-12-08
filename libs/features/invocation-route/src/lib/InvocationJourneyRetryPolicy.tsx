import {
  formatRetryBackoff,
  useInvocationRetryPolicy,
} from '@restate/features-invocation-ui';
import { useRestateContext } from '@restate/features-restate-context';
import { Link } from '@restate/ui-link';
import { formatNumber } from '@restate/util-intl';
import { serviceHref } from '@restate/util-panel';
import type { JourneyStatusInvocation } from './InvocationJourneyModel';

export function JourneyRetryPolicy({
  invocation,
}: {
  invocation: JourneyStatusInvocation;
}) {
  const { baseUrl } = useRestateContext();
  const policy = useInvocationRetryPolicy(invocation);
  const service = invocation.target_service_name;
  if (!policy || !service) {
    return null;
  }
  const limit =
    policy.maxAttempts === undefined
      ? 'no attempt limit'
      : `${formatNumber(policy.maxAttempts)} attempts, then ${
          policy.onMaxAttempts === 'Kill' ? 'kill' : 'pause'
        }`;

  return (
    <div className="ml-1.5 flex min-w-0 items-baseline gap-x-1.5 border-l border-dashed border-strong pb-1 pl-3.5 text-xs whitespace-nowrap">
      <span className="shrink-0 text-subtle">Retry policy</span>
      <span className="min-w-0 truncate tabular-nums">
        <Link
          variant="secondary"
          href={serviceHref(baseUrl, {
            service,
            handler: invocation.target_handler_name,
          })}
        >
          {[formatRetryBackoff(policy), limit].filter(Boolean).join(' · ')}
        </Link>
      </span>
    </div>
  );
}
