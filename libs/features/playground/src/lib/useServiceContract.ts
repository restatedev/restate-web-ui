import { useMemo } from 'react';
import {
  useDeploymentDetails,
  useServiceDetails,
  useServiceOpenApi,
} from '@restate/data-access-admin-api-hooks';
import { useRestateContext } from '@restate/features-restate-context';
import {
  contractForHandlers,
  parseServiceContract,
  type OpenApiDocument,
  type RestateHandlerKind,
  type RestateServiceType,
} from '@restate/util-openapi';

export function useServiceContract(
  service?: string | null,
  deploymentId?: string,
) {
  const enabled = typeof service === 'string' && service.length > 0;
  const { data, error, refetch, isFetching, isPending } = useServiceOpenApi(
    String(service),
    { enabled },
  );
  const {
    data: details,
    error: detailsError,
    isPending: detailsPending,
  } = useServiceDetails(String(service), {
    enabled,
    refetchOnMount: false,
  });
  const isPicked = enabled && Boolean(deploymentId);
  const deployment = useDeploymentDetails(String(deploymentId), {
    enabled: isPicked,
    refetchOnMount: false,
  });
  const picked = isPicked
    ? deployment.data?.services.find(({ name }) => name === service)
    : undefined;
  const keyMismatch =
    picked &&
    details &&
    (picked.ty === 'Service') !== (details.ty === 'Service');
  const { ingressUrl } = useRestateContext();

  const contract = useMemo(() => {
    const parsed = data
      ? parseServiceContract(data as OpenApiDocument)
      : undefined;
    if (!parsed || !isPicked) {
      return parsed;
    }
    if (!picked || !details || keyMismatch || deployment.error) {
      return undefined;
    }
    return contractForHandlers(parsed, picked.handlers, details.handlers);
  }, [data, details, isPicked, keyMismatch, picked, deployment.error]);
  const handlerKinds = useMemo(
    () =>
      new Map<string, RestateHandlerKind | undefined>(
        (picked ?? details)?.handlers.map(({ name, ty }) => [
          name,
          ty ?? undefined,
        ]) ?? [],
      ),
    [details, picked],
  );

  return {
    contract,
    deploymentVersionId: deployment.data?.version_id,
    serviceType: (picked ?? details)?.ty as RestateServiceType | undefined,
    handlerKinds,
    ingressUrl: ingressUrl || contract?.serverUrl || '',
    error: keyMismatch
      ? new Error(
          `This deployment and Latest differ on whether ${service} requires a key. Choose another deployment.`,
        )
      : (error ?? (isPicked ? (deployment.error ?? detailsError) : null)),
    refetch,
    isFetching,
    isPending:
      (enabled && isPending) ||
      (isPicked && (deployment.isPending || detailsPending)),
  };
}
