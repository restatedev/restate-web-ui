import {
  formatRetryBackoff,
  formatRetryMaxAttempts,
  useInvocationRetryPolicy,
} from '@restate/features-invocation-ui';
import { useListServices } from '@restate/data-access-admin-api-hooks';
import { useRestateContext } from '@restate/features-restate-context';
import { Link } from '@restate/ui-link';
import { serviceHref } from '@restate/util-panel';
import type { JourneyStatusInvocation } from './InvocationJourneyModel';

export function JourneyRetryPolicy({
  invocation,
  linkService,
}: {
  invocation: JourneyStatusInvocation;
  linkService: boolean;
}) {
  const { baseUrl } = useRestateContext();
  const policy = useInvocationRetryPolicy(invocation);
  const { data: services } = useListServices();
  const service = invocation.target_service_name;
  if (!policy || !service) {
    return null;
  }
  const pinnedDeployment = invocation.pinned_deployment_id;
  const isLatestDeployment =
    !pinnedDeployment ||
    services.get(service)?.deployment_id === pinnedDeployment;
  const text = [formatRetryBackoff(policy), formatRetryMaxAttempts(policy)]
    .filter(Boolean)
    .join(' · ');

  return (
    <div className="ml-1.5 flex min-w-0 items-baseline gap-x-1.5 border-l border-dashed border-strong pb-1 pl-3.5 text-xs whitespace-nowrap">
      <span className="shrink-0 text-subtle">Retry policy</span>
      <span className="min-w-0 truncate tabular-nums">
        {linkService && isLatestDeployment ? (
          <Link
            variant="secondary"
            href={serviceHref(baseUrl, {
              service,
              handler: invocation.target_handler_name,
            })}
          >
            {text}
          </Link>
        ) : (
          <span className="text-secondary">{text}</span>
        )}
      </span>
    </div>
  );
}
