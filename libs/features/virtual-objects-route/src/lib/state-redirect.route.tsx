import { useServiceCatalog } from '@restate/data-access-admin-api-hooks';
import { useRestateContext } from '@restate/features-restate-context';
import {
  movedFromStateNavigation,
  SERVICE_QUERY_PARAM,
} from '@restate/features-state-object-route';
import { getHrefWithQueryParams } from '@restate/ui-link';
import { PRESERVED_QUERY_PARAMS } from '@restate/util-panel';
import { Navigate, useParams, useSearchParams } from 'react-router';
import { fromStateSectionSearch } from './virtual-objects.filters';

function Component() {
  const { baseUrl } = useRestateContext();
  const { virtualObject: service } = useParams();
  const [searchParams] = useSearchParams();
  const { data: services, isPending } = useServiceCatalog();
  if (isPending) return null;

  const keyedServices = Array.from(services.values()).filter(
    ({ ty }) => ty !== 'Service',
  );
  const candidates = service
    ? keyedServices.filter(({ name }) => name === service)
    : keyedServices;
  const isWorkflow =
    candidates.length > 0 && candidates.every(({ ty }) => ty === 'Workflow');
  const search = fromStateSectionSearch(
    searchParams,
    isWorkflow ? 'filter_id' : 'filter_key',
  );
  if (service) search.set(SERVICE_QUERY_PARAM, service);

  return (
    <Navigate
      to={getHrefWithQueryParams({
        href: `${baseUrl}/${isWorkflow ? 'workflows' : 'virtual-objects'}?${search}`,
        preserveQueryParams: PRESERVED_QUERY_PARAMS,
        searchParams,
      })}
      replace
      state={movedFromStateNavigation}
    />
  );
}

export const stateRedirect = { Component };
