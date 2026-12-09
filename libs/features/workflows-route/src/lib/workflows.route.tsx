import { useServiceCatalog } from '@restate/data-access-admin-api-hooks';
import { ContentPanel, isTabStateParam } from '@restate/ui-content-panel';
import { IconName } from '@restate/ui-icons';
import { ListPageHeader } from '@restate/ui-layout';
import { Link } from '@restate/ui-link';
import type { RailNavGroup } from '@restate/ui-rail';
import { useMemo } from 'react';
import { useLocation, useSearchParams } from 'react-router';
import { WorkflowRuns } from './WorkflowRuns';

const SERVICE_QUERY_PARAM = 'service';

function serviceHref(
  pathname: string,
  searchParams: URLSearchParams,
  service: string,
  currentService: string,
) {
  if (service === currentService) {
    const search = searchParams.toString();
    return search ? `${pathname}?${search}` : pathname;
  }
  const next = new URLSearchParams(searchParams);
  Array.from(next.keys())
    .filter(isTabStateParam)
    .forEach((key) => next.delete(key));
  next.set(SERVICE_QUERY_PARAM, service);
  return `${pathname}?${next}`;
}

function WorkflowsHeader() {
  return (
    <ListPageHeader icon={IconName.Workflow} title="Workflows">
      Workflows are durable, multi-step processes identified by a service and
      workflow ID. Each workflow retains isolated state, its run handler
      executes exactly once for that identity, and other handlers can interact
      with it concurrently.{' '}
      <Link
        href="https://docs.restate.dev/foundations/services#workflow"
        variant="secondary"
        target="_blank"
        rel="noopener noreferrer"
      >
        Learn more
      </Link>
    </ListPageHeader>
  );
}

function Component() {
  const [searchParams] = useSearchParams();
  const { pathname } = useLocation();
  const {
    data: serviceData,
    isPending: isServicesPending,
    error: servicesError,
  } = useServiceCatalog();
  const services = useMemo(
    () =>
      Array.from(serviceData.values())
        .filter((service) => service.ty === 'Workflow')
        .map((service) => service.name)
        .sort((a, b) => a.localeCompare(b)),
    [serviceData],
  );
  const requestedService = searchParams.get(SERVICE_QUERY_PARAM);
  const selectedService =
    services.find((service) => service === requestedService) ??
    services.at(0) ??
    '';
  const serviceGroups = useMemo<RailNavGroup[]>(
    () => [
      {
        id: 'services',
        title: 'Workflows',
        items: services.map((service) => ({
          id: service,
          label: service,
          href: serviceHref(pathname, searchParams, service, selectedService),
        })),
      },
    ],
    [pathname, searchParams, selectedService, services],
  );
  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <WorkflowsHeader />
      <ContentPanel>
        <WorkflowRuns
          service={selectedService}
          serviceGroups={serviceGroups}
          hasServices={services.length > 0}
          isServicesPending={isServicesPending}
          servicesError={servicesError}
        />
      </ContentPanel>
    </div>
  );
}

export const workflows = { Component };
