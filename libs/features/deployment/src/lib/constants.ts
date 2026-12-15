export const DELETE_DEPLOYMENT_QUERY_PARAM = 'deleteDeployment';
export const TAG_DEPLOYMENT_QUERY_PARAM = 'tag-deployment';
export const UNTAG_DEPLOYMENT_QUERY_PARAM = 'untag-deployment';
export const UNTAG_DEPLOYMENT_TAG_QUERY_PARAM = 'deployment-tag';
export const PROMOTE_DEPLOYMENT_QUERY_PARAM = 'promote-deployment';
export const DRAIN_DEPLOYMENT_QUERY_PARAM = 'drain-deployment';

export function tagDeploymentHref(deployment: string) {
  return `?${new URLSearchParams({ [TAG_DEPLOYMENT_QUERY_PARAM]: deployment })}`;
}

export function untagDeploymentHref(deployment: string, tag: string) {
  return `?${new URLSearchParams({
    [UNTAG_DEPLOYMENT_QUERY_PARAM]: deployment,
    [UNTAG_DEPLOYMENT_TAG_QUERY_PARAM]: tag,
  })}`;
}

export function promoteDeploymentHref(deployment: string) {
  return `?${new URLSearchParams({ [PROMOTE_DEPLOYMENT_QUERY_PARAM]: deployment })}`;
}

export function drainDeploymentHref(deployment: string) {
  return `?${new URLSearchParams({ [DRAIN_DEPLOYMENT_QUERY_PARAM]: deployment })}`;
}

export function deleteDeploymentHref(deployment: string) {
  return `?${new URLSearchParams({ [DELETE_DEPLOYMENT_QUERY_PARAM]: deployment })}`;
}
