import type { DeploymentLifecycle } from './lifecycle';

const MAX_NAMED_SERVICES = 4;

function getSummary({
  status,
  latestFor,
  latestElsewhere,
}: DeploymentLifecycle) {
  switch (status) {
    case 'latest':
      return 'Runs new invocations';
    case 'staged':
      return latestFor.length > 0 || latestElsewhere?.length
        ? 'Runs requests with its version header'
        : 'Runs only requests with its version header';
    case 'active':
      return latestElsewhere?.length
        ? 'Runs new invocations of other services'
        : 'Finishes its remaining invocations';
    case 'drained':
      return 'Has no unfinished invocations';
  }
}

function getFacts({
  status,
  latestFor,
  newerFor,
  olderFor,
  latestElsewhere,
}: DeploymentLifecycle) {
  if (latestElsewhere) {
    return status === 'latest'
      ? []
      : [{ label: 'Latest for', services: latestElsewhere }];
  }
  if (status !== 'latest' && status !== 'staged') {
    return [];
  }
  return [
    { label: 'Latest for', services: latestFor },
    { label: 'Staged for', services: newerFor },
    { label: 'Older for', services: olderFor },
  ];
}

export function DeploymentStatusDetails({
  lifecycle,
}: {
  lifecycle: DeploymentLifecycle;
}) {
  const facts = getFacts(lifecycle).filter(
    ({ services }) => services.length > 0,
  );
  return (
    <div className="flex max-w-xs flex-col gap-2 py-1 break-normal wrap-break-word">
      <p className="font-semibold text-inverse">{getSummary(lifecycle)}</p>
      {facts.length > 0 && (
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1">
          {facts.map(({ label, services }) => {
            const hiddenCount = services.length - MAX_NAMED_SERVICES;
            const shownCount =
              hiddenCount > 1 ? MAX_NAMED_SERVICES : services.length;
            return (
              <div key={label} className="contents">
                <dt className="text-inverse-tertiary">{label}</dt>
                <dd className="flex min-w-0 flex-col text-inverse">
                  {[...services]
                    .sort()
                    .slice(0, shownCount)
                    .map((service) => (
                      <span key={service}>{service}</span>
                    ))}
                  {hiddenCount > 1 && (
                    <span className="text-inverse-muted">
                      and {hiddenCount} more
                    </span>
                  )}
                </dd>
              </div>
            );
          })}
        </dl>
      )}
    </div>
  );
}
