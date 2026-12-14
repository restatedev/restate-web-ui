import type {
  BatchInvocationsRequestBody,
  BatchInvocationsResponse,
} from '@restate/data-access-admin-api-spec';
import {
  CancelledError,
  type MutationFunction,
  onlineManager,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query';
import { adminApi } from '@restate/data-access-admin-api';
import { useAdminBaseUrl } from '@restate/data-access-admin-api';
import type { HookMutationOptions } from '@restate/data-access-admin-api';
import { useState, useEffect, useRef } from 'react';
import { selectedIdBatches } from '@restate/data-access-query';
import { refreshAfterInvocationAction } from './queryMatchers';

const batchMutationOptions = { networkMode: 'always', retry: false } as const;

type BatchRun = {
  controller: AbortController;
  pause?: PromiseWithResolvers<void>;
};

function requestGroups<Body extends BatchInvocationsRequestBody>(
  body: Body,
  size: number,
) {
  if ('filters' in body) {
    return (selectedIdBatches(body.filters) ?? [body.filters]).map(
      (filters) => ({ ...body, filters }),
    );
  }
  const ids = [...new Set(body.invocationIds)];
  const groups = [];
  for (let i = 0; i < ids.length; i += size) {
    groups.push({ ...body, invocationIds: ids.slice(i, i + size) });
  }
  return groups;
}

function useBatchMutationFn<Body extends BatchInvocationsRequestBody>(
  batchSize: number,
  sendPage: MutationFunction<
    BatchInvocationsResponse | undefined,
    { body?: Body; signal?: AbortSignal }
  >,
  onProgress?: (response: BatchInvocationsResponse) => void,
) {
  const runs = useRef<Map<string, BatchRun> | null>(null);
  const [paused, setPaused] = useState<string[]>([]);

  useEffect(() => {
    const active = new Map<string, BatchRun>();
    runs.current = active;
    return () => {
      runs.current = null;
      for (const run of active.values()) {
        run.controller.abort();
        run.pause?.resolve();
      }
      active.clear();
    };
  }, []);

  function pause(id: string) {
    const run = runs.current?.get(id);
    if (!run || run.pause) return;
    run.pause = Promise.withResolvers<void>();
    setPaused((ids) => [...ids, id]);
  }

  function resume(id: string) {
    const run = runs.current?.get(id);
    if (!run?.pause) return;
    run.pause.resolve();
    delete run.pause;
    setPaused((ids) => ids.filter((pausedId) => pausedId !== id));
  }

  function cancel(id: string) {
    runs.current?.get(id)?.controller.abort();
    resume(id);
    runs.current?.delete(id);
  }

  const mutationFn: MutationFunction<
    BatchInvocationsResponse,
    { id: string; body?: Body }
  > = async ({ id, body }, context) => {
    if (!runs.current) throw new CancelledError();
    cancel(id);
    const run: BatchRun = { controller: new AbortController() };
    runs.current.set(id, run);
    const isActive = () => runs.current?.get(id) === run;

    try {
      if (!body) throw new Error('Missing batch request');
      if (!Number.isInteger(batchSize) || batchSize < 1)
        throw new Error('Invalid batch size');
      const pageSize = Math.min(batchSize, 1000);
      const groups = requestGroups(body, pageSize);

      const result: BatchInvocationsResponse = {
        successful: 0,
        failed: 0,
        failedInvocationIds: [],
        hasMore: false,
      };
      for (const [index, group] of groups.entries()) {
        let after = 'after' in group ? group.after : undefined;
        do {
          while (isActive() && run.pause) await run.pause.promise;
          if (!isActive()) throw new CancelledError();
          if (!onlineManager.isOnline()) {
            throw new Error(
              'You are offline. The batch operation has stopped.',
            );
          }
          const page = await sendPage(
            {
              body: { ...group, pageSize, ...(after && { after }) } as Body,
              signal: run.controller.signal,
            },
            context,
          );
          if (!isActive()) throw new CancelledError();
          if (!page) throw new Error('No response from server');
          if (page.hasMore && !page.next)
            throw new Error('Missing batch cursor');
          result.successful += page.successful;
          result.failed += page.failed;
          result.failedInvocationIds?.push(...(page.failedInvocationIds ?? []));
          onProgress?.(
            index < groups.length - 1 ? { ...page, hasMore: true } : page,
          );
          after = page.hasMore ? page.next : undefined;
        } while (after);
      }
      return result;
    } catch (error) {
      if (!isActive()) throw new CancelledError();
      throw error;
    } finally {
      if (isActive()) {
        resume(id);
        runs.current?.delete(id);
      }
    }
  };

  return {
    mutationFn,
    pause,
    resume,
    isPaused: (id: string) => paused.includes(id),
    cancel,
  };
}

export function useBatchCancelInvocations(
  batchSize: number,
  options?: Omit<
    HookMutationOptions<'/query/invocations/cancel', 'post'>,
    'mutationFn'
  > & {
    onProgress?: (response: BatchInvocationsResponse) => void;
  },
) {
  const baseUrl = useAdminBaseUrl();
  const queryClient = useQueryClient();
  const {
    onProgress,
    onError,
    onMutate,
    onSuccess,
    onSettled,
    ...restOptions
  } = options ?? {};

  const mutationOptions = adminApi(
    'mutate',
    '/query/invocations/cancel',
    'post',
    {
      baseUrl,
    },
  );

  const { mutationFn, pause, resume, isPaused, cancel } = useBatchMutationFn(
    batchSize,
    mutationOptions.mutationFn,
    onProgress,
  );

  const result = useMutation({
    ...mutationOptions,
    ...restOptions,
    ...batchMutationOptions,
    mutationFn,
    onSuccess(data, variables, context, meta) {
      void refreshAfterInvocationAction(queryClient, { isAccepted: true });

      onSuccess?.(data, variables, context, meta);
    },
    onError(error, variables, onMutateResult, context) {
      void refreshAfterInvocationAction(queryClient, { isAccepted: true });
      onError?.(error, variables, onMutateResult, context);
    },
    onSettled(data, error, variables, onMutateResult, context) {
      onSettled?.(data, error, variables, onMutateResult, context);
    },
    onMutate(variables, context) {
      onMutate?.(variables, context);
    },
  });
  return {
    ...result,
    pause,
    resume,
    isPaused,
    cancel,
  };
}

export function useBatchPurgeInvocations(
  batchSize: number,
  options?: Omit<
    HookMutationOptions<'/query/invocations/purge', 'post'>,
    'mutationFn'
  > & {
    onProgress?: (response: BatchInvocationsResponse) => void;
  },
) {
  const baseUrl = useAdminBaseUrl();
  const queryClient = useQueryClient();
  const {
    onProgress,
    onError,
    onMutate,
    onSettled,
    onSuccess,
    ...restOptions
  } = options ?? {};

  const mutationOptions = adminApi(
    'mutate',
    '/query/invocations/purge',
    'post',
    {
      baseUrl,
    },
  );

  const { mutationFn, pause, resume, isPaused, cancel } = useBatchMutationFn(
    batchSize,
    mutationOptions.mutationFn,
    onProgress,
  );

  const result = useMutation({
    ...mutationOptions,
    ...restOptions,
    ...batchMutationOptions,
    mutationFn,
    onSuccess(data, variables, context, meta) {
      void refreshAfterInvocationAction(queryClient);

      onSuccess?.(data, variables, context, meta);
    },
    onError(error, variables, onMutateResult, context) {
      void refreshAfterInvocationAction(queryClient);
      onError?.(error, variables, onMutateResult, context);
    },
    onSettled(data, error, variables, onMutateResult, context) {
      onSettled?.(data, error, variables, onMutateResult, context);
    },
    onMutate(variables, context) {
      onMutate?.(variables, context);
    },
  });
  return {
    ...result,
    pause,
    resume,
    isPaused,
    cancel,
  };
}

export function useBatchRestateAsNewInvocations(
  batchSize: number,
  options?: Omit<
    HookMutationOptions<'/query/invocations/restart-as-new', 'post'>,
    'mutationFn'
  > & {
    onProgress?: (response: BatchInvocationsResponse) => void;
  },
) {
  const baseUrl = useAdminBaseUrl();
  const queryClient = useQueryClient();
  const {
    onProgress,
    onError,
    onMutate,
    onSettled,
    onSuccess,
    ...restOptions
  } = options ?? {};

  const mutationOptions = adminApi(
    'mutate',
    '/query/invocations/restart-as-new',
    'post',
    {
      baseUrl,
    },
  );

  const { mutationFn, pause, resume, isPaused, cancel } = useBatchMutationFn(
    batchSize,
    mutationOptions.mutationFn,
    onProgress,
  );

  const result = useMutation({
    ...mutationOptions,
    ...restOptions,
    ...batchMutationOptions,
    mutationFn,
    onSuccess(data, variables, context, meta) {
      void refreshAfterInvocationAction(queryClient);

      onSuccess?.(data, variables, context, meta);
    },
    onError(error, variables, onMutateResult, context) {
      void refreshAfterInvocationAction(queryClient);
      onError?.(error, variables, onMutateResult, context);
    },
    onSettled(data, error, variables, onMutateResult, context) {
      onSettled?.(data, error, variables, onMutateResult, context);
    },
    onMutate(variables, context) {
      onMutate?.(variables, context);
    },
  });
  return {
    ...result,
    pause,
    resume,
    isPaused,
    cancel,
  };
}

export function useBatchKillInvocations(
  batchSize: number,
  options?: Omit<
    HookMutationOptions<'/query/invocations/kill', 'post'>,
    'mutationFn'
  > & {
    onProgress?: (response: BatchInvocationsResponse) => void;
  },
) {
  const baseUrl = useAdminBaseUrl();
  const queryClient = useQueryClient();
  const {
    onProgress,
    onError,
    onMutate,
    onSettled,
    onSuccess,
    ...restOptions
  } = options ?? {};

  const mutationOptions = adminApi(
    'mutate',
    '/query/invocations/kill',
    'post',
    {
      baseUrl,
    },
  );

  const { mutationFn, pause, resume, isPaused, cancel } = useBatchMutationFn(
    batchSize,
    mutationOptions.mutationFn,
    onProgress,
  );

  const result = useMutation({
    ...mutationOptions,
    ...restOptions,
    ...batchMutationOptions,
    mutationFn,
    onSuccess(data, variables, context, meta) {
      void refreshAfterInvocationAction(queryClient);

      onSuccess?.(data, variables, context, meta);
    },
    onError(error, variables, onMutateResult, context) {
      void refreshAfterInvocationAction(queryClient);
      onError?.(error, variables, onMutateResult, context);
    },
    onSettled(data, error, variables, onMutateResult, context) {
      onSettled?.(data, error, variables, onMutateResult, context);
    },
    onMutate(variables, context) {
      onMutate?.(variables, context);
    },
  });
  return {
    ...result,
    pause,
    resume,
    isPaused,
    cancel,
  };
}

export function useBatchPauseInvocations(
  batchSize: number,
  options?: Omit<
    HookMutationOptions<'/query/invocations/pause', 'post'>,
    'mutationFn'
  > & {
    onProgress?: (response: BatchInvocationsResponse) => void;
  },
) {
  const baseUrl = useAdminBaseUrl();
  const queryClient = useQueryClient();
  const {
    onProgress,
    onError,
    onMutate,
    onSettled,
    onSuccess,
    ...restOptions
  } = options ?? {};

  const mutationOptions = adminApi(
    'mutate',
    '/query/invocations/pause',
    'post',
    {
      baseUrl,
    },
  );

  const { mutationFn, pause, resume, isPaused, cancel } = useBatchMutationFn(
    batchSize,
    mutationOptions.mutationFn,
    onProgress,
  );

  const result = useMutation({
    ...mutationOptions,
    ...restOptions,
    ...batchMutationOptions,
    mutationFn,
    onSuccess(data, variables, context, meta) {
      void refreshAfterInvocationAction(queryClient, { isAccepted: true });

      onSuccess?.(data, variables, context, meta);
    },
    onError(error, variables, onMutateResult, context) {
      void refreshAfterInvocationAction(queryClient, { isAccepted: true });
      onError?.(error, variables, onMutateResult, context);
    },
    onSettled(data, error, variables, onMutateResult, context) {
      onSettled?.(data, error, variables, onMutateResult, context);
    },
    onMutate(variables, context) {
      onMutate?.(variables, context);
    },
  });

  return {
    ...result,
    pause,
    resume,
    isPaused,
    cancel,
  };
}

export function useBatchResumeInvocations(
  batchSize: number,
  options?: Omit<
    HookMutationOptions<'/query/invocations/resume', 'post'>,
    'mutationFn'
  > & {
    onProgress?: (response: BatchInvocationsResponse) => void;
  },
) {
  const baseUrl = useAdminBaseUrl();
  const queryClient = useQueryClient();
  const {
    onProgress,
    onError,
    onMutate,
    onSettled,
    onSuccess,
    ...restOptions
  } = options ?? {};

  const mutationOptions = adminApi(
    'mutate',
    '/query/invocations/resume',
    'post',
    {
      baseUrl,
    },
  );

  const { mutationFn, pause, resume, isPaused, cancel } = useBatchMutationFn(
    batchSize,
    mutationOptions.mutationFn,
    onProgress,
  );

  const result = useMutation({
    ...mutationOptions,
    ...restOptions,
    ...batchMutationOptions,
    mutationFn,
    onSuccess(data, variables, context, meta) {
      void refreshAfterInvocationAction(queryClient);

      onSuccess?.(data, variables, context, meta);
    },
    onError(error, variables, onMutateResult, context) {
      void refreshAfterInvocationAction(queryClient);
      onError?.(error, variables, onMutateResult, context);
    },
    onSettled(data, error, variables, onMutateResult, context) {
      onSettled?.(data, error, variables, onMutateResult, context);
    },
    onMutate(variables, context) {
      onMutate?.(variables, context);
    },
  });

  return {
    ...result,
    pause,
    resume,
    isPaused,
    cancel,
  };
}
