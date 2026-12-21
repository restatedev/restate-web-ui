import { useMemo } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  invalidateInvocationQueries,
  useDeploymentDetails,
  useServiceDetails,
} from '@restate/data-access-admin-api-hooks';
import {
  useCodecRuntime,
  useResolvedCodecOptions,
} from '@restate/features-codec';

const INVALIDATION_DELAYS = [2_000, 4_000, 8_000, 16_000, 32_000];

export function usePlaygroundFetcher(
  service: string,
  handlerName?: string,
  deploymentId?: string,
) {
  const { data: serviceDetails } = useServiceDetails(service, {
    refetchOnMount: false,
  });
  const { data: deployment } = useDeploymentDetails(String(deploymentId), {
    enabled: Boolean(deploymentId),
    refetchOnMount: false,
  });
  const picked = deploymentId
    ? deployment?.services.find(({ name }) => name === service)
    : undefined;
  const handlers = (deploymentId ? picked : serviceDetails)?.handlers;
  const codecOptions = useMemo(
    () => ({
      service: {
        value: {
          name: service,
          metadata: deploymentId ? (picked?.metadata ?? {}) : undefined,
        },
      },
      ...(deploymentId ? { deploymentId: { value: deploymentId } } : {}),
    }),
    [deploymentId, picked?.metadata, service],
  );
  const resolvedServiceOptions = useResolvedCodecOptions(codecOptions);
  const queryClient = useQueryClient();
  const { createFetcherWithCodec } = useCodecRuntime();

  return useMemo(
    () =>
      createFetcherWithCodec(
        () => {
          if (!resolvedServiceOptions) {
            return undefined;
          }
          const handler = handlerName
            ? handlers?.find(({ name }) => name === handlerName)
            : undefined;
          const { deploymentId: pickedDeploymentId, ...rest } =
            resolvedServiceOptions;
          return {
            ...rest,
            ...(deploymentId ? { deploymentId: pickedDeploymentId } : {}),
            handler: handler ? { value: handler } : undefined,
          };
        },
        (request) => {
          if (request.method === 'GET') {
            return;
          }
          const invalidate = () => {
            if (
              typeof document !== 'undefined' &&
              document.visibilityState !== 'visible'
            ) {
              return;
            }
            void invalidateInvocationQueries(queryClient);
          };
          invalidate();
          for (const delay of INVALIDATION_DELAYS) {
            setTimeout(invalidate, delay);
          }
        },
      ),
    [
      createFetcherWithCodec,
      deploymentId,
      handlerName,
      handlers,
      queryClient,
      resolvedServiceOptions,
    ],
  );
}
