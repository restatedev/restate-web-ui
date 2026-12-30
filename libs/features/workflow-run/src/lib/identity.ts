import { leaveOtherScope } from '@restate/util-scope';

export const WORKFLOWS_PATH = '/workflows';
export const WORKFLOW_SCOPE_QUERY_PARAM = 'scope';

export interface WorkflowRunIdentity {
  service: string;
  id: string;
  scope?: string;
}

export function workflowRunHref(
  baseUrl: string,
  { service, id, scope }: WorkflowRunIdentity,
): string {
  const pathname = `${leaveOtherScope(baseUrl, scope)}${WORKFLOWS_PATH}/${encodeURIComponent(service)}/${encodeURIComponent(id)}`;
  if (scope === undefined) return pathname;
  const searchParams = new URLSearchParams();
  searchParams.set(WORKFLOW_SCOPE_QUERY_PARAM, scope);
  return `${pathname}?${searchParams}`;
}

export function formatWorkflowRunIdentity({
  service,
  id,
  scope,
}: WorkflowRunIdentity): string {
  return scope ? `Scope ${scope} · ${service} / ${id}` : `${service} / ${id}`;
}
