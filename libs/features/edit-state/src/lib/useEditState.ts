import {
  getServiceKeyStateQueryOptions,
  getSetServiceStateMutationOptions,
  useAdminBaseUrl,
} from '@restate/data-access-admin-api';
import {
  convertStateToObject,
  isStateQuery,
} from '@restate/data-access-admin-api-hooks';
import type { StateResponse } from '@restate/data-access-admin-api-spec';
import {
  useCodecRuntime,
  useDecodeState,
  type RestateCodecOptions,
} from '@restate/features-codec';
import {
  base64ToUint8Array,
  uint8ArrayToUtf8OrByteArray,
} from '@restate/util-binary';
import { RestateError } from '@restate/util-errors';
import {
  useMutation,
  type UseMutationOptions,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { useCallback } from 'react';
import { waitForStateUpdate } from './waitForStateUpdate';

function isValidJSON(value: unknown) {
  try {
    return Boolean(JSON.stringify(value));
  } catch {
    return false;
  }
}

export type EditStateValue = string | { base64: string } | undefined;

function sizeOfBase64Value(value: string) {
  try {
    return base64ToUint8Array(value).length;
  } catch {
    return value.length;
  }
}

function decodeBase64StateValue(key: string, base64: string) {
  try {
    return uint8ArrayToUtf8OrByteArray(base64ToUint8Array(base64));
  } catch {
    throw new RestateError(
      `The value for "${key}" is not valid Base64. Please fix it or switch the value format to Text.`,
    );
  }
}

export function useEditState(
  service?: string,
  objectKey?: string,
  scope?: string,
  {
    enabled,
    openCount,
    resolveCodecMetadata = true,
    ...options
  }: UseMutationOptions<
    StateResponse['state'] | undefined,
    RestateError | Error,
    {
      state: Record<string, EditStateValue>;
      keep?: string[];
      partial?: boolean;
    }
  > & {
    enabled?: boolean;
    openCount?: number;
    resolveCodecMetadata?: boolean;
  } = {},
) {
  const baseUrl = useAdminBaseUrl();
  const codecOptions = {
    ...(resolveCodecMetadata && {
      service: {
        value: {
          name: service,
        },
      },
    }),
    key: objectKey,
  } satisfies RestateCodecOptions;
  const { encode, options: resolvedCodecOptions } =
    useCodecRuntime(codecOptions);
  const queryOptions = getServiceKeyStateQueryOptions(baseUrl, {
    service: String(service),
    key: String(objectKey),
    scope,
  });
  const query = useQuery({
    ...queryOptions,
    queryKey: [...queryOptions.queryKey, { openCount }],
    enabled: enabled && Boolean(service),
    staleTime: 0,
    gcTime: 0,
    refetchOnMount: true,
  });
  const version = query.data?.version;
  const decodedQuery = useDecodeState(
    query.data?.state,
    query.data?.version,
    true,
    {
      ...codecOptions,
      command: { type: 'GetState' },
    },
  );
  const { mutationFn, mutationKey, meta } = getSetServiceStateMutationOptions(
    baseUrl,
    {
      service: String(service),
    },
  );
  const queryClient = useQueryClient();

  const mutate = useCallback(
    async (variables: {
      state: Record<string, EditStateValue>;
      keep?: string[];
      partial?: boolean;
    }) => {
      if (!version && variables.partial) {
        throw new RestateError(
          'Partial updates to the state are not supported. Please replace the entire state instead.',
        );
      }

      if (
        !variables.state ||
        typeof variables.state !== 'object' ||
        !isValidJSON(variables.state)
      ) {
        throw new RestateError('Please enter a valid value');
      }

      const encodedVariables = convertStateToObject(
        await Promise.all(
          Object.entries(variables.state).map(([key, value]) => {
            if (value && typeof value === 'object') {
              return Promise.resolve({
                name: key,
                value: decodeBase64StateValue(key, value.base64),
              });
            }

            return Promise.resolve(
              encode(value, {
                ...resolvedCodecOptions,
                command: {
                  type: 'SetState',
                  name: key,
                },
              }),
            ).then((encodedValue) => ({
              name: key,
              value: uint8ArrayToUtf8OrByteArray(
                base64ToUint8Array(encodedValue),
              ),
            }));
          }),
        ),
      );

      const { partial, keep } = variables;
      const isEdit = partial || keep !== undefined;
      const removedKeys = partial
        ? []
        : (query.data?.state ?? [])
            .map(({ name }) => name)
            .filter(
              (name) =>
                !keep?.includes(name) && !Object.hasOwn(encodedVariables, name),
            );

      return mutationFn(
        {
          parameters: { path: { service: String(service) } },
          body: {
            object_key: String(objectKey),
            ...(scope !== undefined && { scope }),
            ...(isEdit && { version }),
            new_state: {
              ...convertStateToObject(
                (query.data?.state ?? [])
                  .filter(({ name }) => partial || keep?.includes(name))
                  .map(({ name, value }) => ({
                    name,
                    value: uint8ArrayToUtf8OrByteArray(
                      base64ToUint8Array(value),
                    ),
                  })),
              ),
              ...encodedVariables,
            },
          },
        },
        { client: queryClient, meta },
      ).then(async () => {
        const data = isEdit
          ? await waitForStateUpdate(
              query.refetch,
              version,
              encodedVariables,
              removedKeys,
            )
          : (await query.refetch()).data;

        return data?.state;
      });
    },
    [
      encode,
      meta,
      mutationFn,
      objectKey,
      query,
      queryClient,
      resolvedCodecOptions,
      scope,
      service,
      version,
    ],
  );

  const mutation = useMutation({
    mutationFn: mutate,
    mutationKey,
    meta,
    onSuccess(data, variables, context, mutationMeta) {
      options?.onSuccess?.(data, variables, context, mutationMeta);
      const listStatePath = `/query/services/${service}/state`;
      queryClient.setQueriesData(
        {
          predicate: (query) => {
            const [resolvedUrl] = query.queryKey;
            return (
              typeof resolvedUrl === 'string' &&
              (resolvedUrl === listStatePath ||
                resolvedUrl.startsWith(`${listStatePath}?`))
            );
          },
        },
        (
          oldData:
            | {
                objects: {
                  key: string;
                  scope?: string;
                  state: { name: string; value?: string; size: number }[];
                }[];
              }
            | undefined,
        ) => {
          if (!oldData || !data) {
            return oldData;
          }

          return {
            ...oldData,
            objects: oldData.objects.map((oldObject) => {
              if (oldObject.key === objectKey && oldObject.scope === scope) {
                return {
                  ...oldObject,
                  state: data.map(({ name, value }) => ({
                    name,
                    value,
                    size: sizeOfBase64Value(value),
                  })),
                };
              }

              return oldObject;
            }),
          };
        },
      );
      queryClient.invalidateQueries({
        predicate: (query) =>
          isStateQuery(query, String(service), String(objectKey)),
      });
    },
  });

  return {
    mutation,
    decodedQuery: {
      ...decodedQuery,
      isPending: query.isPending || decodedQuery.isPending,
      error: query.error || decodedQuery.error,
      data:
        query.data && !decodedQuery.isPlaceholderData
          ? decodedQuery.data
          : undefined,
    },
  };
}
