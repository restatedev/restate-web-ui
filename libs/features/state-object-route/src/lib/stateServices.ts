import {
  useServiceCatalog,
  useSessionObjectServices,
} from '@restate/data-access-admin-api-hooks';
import { useRestateContext } from '@restate/features-restate-context';
import { useMemo } from 'react';
import { useParams, useSearchParams } from 'react-router';
import invariant from 'tiny-invariant';

export type StateRouteServiceType = 'virtual_object' | 'workflow';

type StateRouteService = {
  name: string;
  serviceType?: StateRouteServiceType;
};

export function getStateServiceSearch(searchParams: URLSearchParams) {
  const newSearchParams = new URLSearchParams(searchParams);
  Array.from(newSearchParams.keys())
    .filter((key) => key.startsWith('filter_') || key.startsWith('sysFilter_'))
    .forEach((key) => newSearchParams.delete(key));

  return newSearchParams.toString();
}

export function getStateServiceHref({
  baseUrl,
  service,
  searchParams,
  currentService,
}: {
  baseUrl: string;
  service: string;
  searchParams: URLSearchParams;
  currentService?: string;
}) {
  const search =
    service === currentService
      ? searchParams.toString()
      : getStateServiceSearch(searchParams);
  return `${baseUrl}/state/${encodeURIComponent(service)}${
    search ? `?${search}` : ''
  }`;
}

function getStateRouteServiceType(
  serviceType: string | undefined,
): StateRouteServiceType | undefined {
  if (serviceType === 'VirtualObject') return 'virtual_object';
  if (serviceType === 'Workflow') return 'workflow';
  return undefined;
}

const LAST_SERVICE_STORAGE_KEY = 'state_last_service';

export function rememberStateService(service: string) {
  try {
    localStorage.setItem(LAST_SERVICE_STORAGE_KEY, service);
  } catch {
    return;
  }
}

export function getDefaultStateService(services: string[]) {
  if (typeof window !== 'undefined') {
    const previousSelectedState = localStorage.getItem(
      LAST_SERVICE_STORAGE_KEY,
    );
    return previousSelectedState && services.includes(previousSelectedState)
      ? previousSelectedState
      : services.at(0);
  }
  return services.at(0);
}

export function useStateServiceCatalog() {
  const {
    data: serviceData,
    isPending: isServicesPending,
    error,
  } = useServiceCatalog();
  const { services: sessionObjects } = useSessionObjectServices();

  return useMemo(() => {
    const byName = new Map<string, StateRouteService>();
    const sessionObjectNames = new Set(
      sessionObjects.map((service) => service.name),
    );

    for (const service of serviceData.values()) {
      const serviceType = getStateRouteServiceType(service.ty);
      if (!serviceType || sessionObjectNames.has(service.name)) continue;
      byName.set(service.name, {
        name: service.name,
        serviceType,
      });
    }

    const sortByName = (a: StateRouteService, b: StateRouteService) =>
      a.name.localeCompare(b.name);
    const virtualObjects = Array.from(byName.values())
      .filter((service) => service.serviceType === 'virtual_object')
      .sort(sortByName);
    const workflows = Array.from(byName.values())
      .filter((service) => service.serviceType === 'workflow')
      .sort(sortByName);
    const services = [...virtualObjects, ...workflows].map(
      (service) => service.name,
    );
    const serviceTypes = new Map(
      [...virtualObjects, ...workflows].map((service) => [
        service.name,
        service.serviceType,
      ]),
    );

    return {
      isPending: isServicesPending,
      error,
      isUsingPlaceholderServices: false,
      services,
      serviceTypes,
      virtualObjects: virtualObjects.map((service) => service.name),
      workflows: workflows.map((service) => service.name),
    };
  }, [isServicesPending, serviceData, error, sessionObjects]);
}

export function useValidateVirtualObject(serviceParamOverride?: string) {
  const { virtualObject: routeServiceParam } = useParams<{
    virtualObject: string;
  }>();
  const serviceParam = serviceParamOverride ?? routeServiceParam;
  invariant(serviceParam, 'Missing virtualObject param');
  const [searchParams] = useSearchParams();
  const { baseUrl } = useRestateContext();
  const {
    isPending,
    isUsingPlaceholderServices,
    services,
    serviceTypes,
    virtualObjects,
    workflows,
  } = useStateServiceCatalog();
  const defaultService = getDefaultStateService(services);
  const canRedirect = !isPending && !isUsingPlaceholderServices;
  const isValid = services.includes(serviceParam);

  return {
    isValidating: isPending,
    isValid: !canRedirect || isValid,
    redirectTo:
      canRedirect && services.length > 0 && !isValid && defaultService
        ? getStateServiceHref({
            baseUrl,
            service: defaultService,
            searchParams,
          })
        : undefined,
    services,
    serviceType: serviceTypes.get(serviceParam),
    virtualObjects,
    workflows,
  };
}
