import { useMemo } from 'react';
import {
  getPrimaryServiceRoute,
  useServiceDetails,
  useServiceOpenApi,
  useServiceRoutes,
} from '@restate/data-access-admin-api-hooks';
import { useRestateContext } from '@restate/features-restate-context';
import {
  parseServiceContract,
  type OpenApiDocument,
  type RestateHandlerKind,
  type RestateServiceType,
} from '@restate/util-openapi';

export function useServiceContract(
  service?: string | null,
  requestedTag?: string,
) {
  const { byService, isLoaded } = useServiceRoutes();
  const routes = service ? byService.get(service) : undefined;
  const tag =
    requestedTag && routes?.taggedRoutes.has(requestedTag)
      ? requestedTag
      : routes && !routes.defaultRoute
        ? getPrimaryServiceRoute(routes)?.tag
        : undefined;
  const enabled =
    typeof service === 'string' &&
    service.length > 0 &&
    (isLoaded || Boolean(requestedTag));
  const { data, error, refetch, isFetching, isPending } = useServiceOpenApi(
    String(service),
    { enabled, tag },
  );
  const { data: details } = useServiceDetails(String(service), {
    enabled,
    refetchOnMount: false,
    tag,
  });
  const { ingressUrl } = useRestateContext();

  const contract = useMemo(
    () => (data ? parseServiceContract(data as OpenApiDocument) : undefined),
    [data],
  );
  const handlerKinds = useMemo(
    () =>
      new Map<string, RestateHandlerKind | undefined>(
        details?.handlers.map(({ name, ty }) => [name, ty ?? undefined]) ?? [],
      ),
    [details],
  );

  return {
    contract,
    deploymentTag: tag,
    serviceTags: [...(routes?.taggedRoutes.keys() ?? [])].sort(),
    serviceType: details?.ty as RestateServiceType | undefined,
    handlerKinds,
    ingressUrl: ingressUrl || contract?.serverUrl || '',
    error,
    refetch,
    isFetching,
    isPending: enabled && isPending,
  };
}
