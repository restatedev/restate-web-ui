import { useListWorkflowRuns } from '@restate/data-access-admin-api-hooks';
import {
  type components,
  TERMINAL_INVOCATION_STATUSES,
} from '@restate/data-access-admin-api-spec';
import {
  stateObjectId,
  useObjectTable,
} from '@restate/features-state-object-route';
import { useMemo } from 'react';

type ListWorkflowRunsRequest = components['schemas']['ListWorkflowRunsRequest'];

export interface WorkflowRunRow {
  id: string;
  service: string;
  key: string;
  scope?: string;
  invocation: components['schemas']['InvocationV2'];
}

function withFinalDuration(invocation: components['schemas']['InvocationV2']) {
  return TERMINAL_INVOCATION_STATUSES.includes(invocation.status)
    ? invocation
    : { ...invocation, duration: undefined };
}

function toRow(
  invocation: components['schemas']['InvocationV2'],
): WorkflowRunRow {
  const identity = {
    service: invocation.target_service_name,
    key: invocation.target_service_key ?? '',
    ...(typeof invocation.scope === 'string'
      ? { scope: invocation.scope }
      : {}),
  };
  return {
    ...identity,
    id: stateObjectId(identity),
    invocation: withFinalDuration(invocation),
  };
}

export function useWorkflowRunList(
  request: Omit<ListWorkflowRunsRequest, 'after'>,
) {
  const enabled = request.services.length > 0;
  const list = useListWorkflowRuns(request, { enabled });
  const pages = useMemo(
    () =>
      (list.data?.pages ?? []).map((page) => ({
        rows: (page?.rows ?? []).map(toRow),
        limit: page?.limit ?? 0,
        fetchedAt: page?.fetchedAt,
      })),
    [list.data],
  );
  return useObjectTable(
    { ...list, isPending: enabled && list.isPending },
    pages,
  );
}
