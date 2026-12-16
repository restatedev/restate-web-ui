import { useDeploymentLabel } from '@restate/features-deployment';
import type {
  BreadcrumbComponentProps,
  PageDefinition,
} from '@restate/ui-breadcrumbs';
import { TruncateMiddle } from '@restate/ui-tooltip';
import { Copy } from '@restate/ui-copy';
import { Icon, IconName } from '@restate/ui-icons';
import {
  formatVirtualObjectInstanceIdentity,
  virtualObjectScopeFromSearch,
} from '@restate/features-virtual-object-instance';
import {
  formatWorkflowRunIdentity,
  workflowScopeFromSearch,
} from '@restate/features-workflow-run';

export type CrumbFragment = Omit<PageDefinition, 'pattern'>;

function CurrentCopy({ crumb }: BreadcrumbComponentProps) {
  return (
    crumb.isCurrent && <Copy copyText={crumb.label} size="2xs" tone="muted" />
  );
}

function IdentifierCrumbContent({ crumb }: BreadcrumbComponentProps) {
  return (
    <>
      <Icon name={crumb.icon} size="xs" tone="subtle" className="shrink-0" />
      <span
        data-crumb-label
        className="flex min-w-0 items-center font-mono [word-spacing:-0.5ch]"
      >
        <TruncateMiddle
          text={crumb.label}
          className="max-w-full min-w-0 truncate"
        />
      </span>
      <CurrentCopy crumb={crumb} />
    </>
  );
}

function DeploymentCrumbContent({ crumb }: BreadcrumbComponentProps) {
  const { icon } = useDeploymentLabel(crumb.label);
  return <IdentifierCrumbContent crumb={{ ...crumb, icon }} />;
}

function VQueueCrumbContent({ crumb }: BreadcrumbComponentProps) {
  return (
    <>
      <Icon name={crumb.icon} size="xs" tone="subtle" className="rotate-90" />
      <span data-crumb-label className="min-w-0 truncate">
        {crumb.label}
      </span>
      <CurrentCopy crumb={crumb} />
    </>
  );
}

export const overviewCrumb: CrumbFragment = {
  kind: 'list',
  resource: 'overview',
  label: 'Overview',
  icon: IconName.House,
};

export const invocationsCrumb: CrumbFragment = {
  kind: 'list',
  resource: 'invocations',
  label: 'Invocations',
  icon: IconName.Invocation,
};

export const invocationCrumb: CrumbFragment = {
  currentOnly: true,
  kind: 'detail',
  resource: 'invocations',
  label: (params) => params['id'] ?? '',
  icon: IconName.Invocation,
  Content: IdentifierCrumbContent,
};

export const virtualObjectsCrumb: CrumbFragment = {
  kind: 'list',
  resource: 'virtual-objects',
  label: 'Virtual Objects',
  icon: IconName.VirtualObject,
};

export const actorsCrumb: CrumbFragment = {
  kind: 'list',
  resource: 'actors',
  label: 'Actors',
  icon: IconName.TableProperties,
};

export const actorKeyCrumb: CrumbFragment = {
  kind: 'detail',
  resource: 'actors',
  label: (params) =>
    formatVirtualObjectInstanceIdentity({
      service: params['service'] ?? '',
      key: params['key'] ?? '',
    }),
  icon: IconName.TableProperties,
  Content: IdentifierCrumbContent,
};

export const virtualObjectInstanceCrumb: CrumbFragment = {
  kind: 'detail',
  resource: 'virtual-objects',
  label: (params, search) => {
    const scope = virtualObjectScopeFromSearch(search);
    return formatVirtualObjectInstanceIdentity({
      service: params['service'] ?? '',
      key: params['key'] ?? '',
      ...(scope ? { scope } : {}),
    });
  },
  icon: IconName.VirtualObject,
  Content: IdentifierCrumbContent,
};

export const workflowsCrumb: CrumbFragment = {
  kind: 'list',
  resource: 'workflows',
  label: 'Workflows',
  icon: IconName.Workflow,
};

export const workflowRunCrumb: CrumbFragment = {
  kind: 'detail',
  resource: 'workflows',
  label: (params, search) => {
    const scope = workflowScopeFromSearch(search);
    return formatWorkflowRunIdentity({
      service: params['service'] ?? '',
      id: params['workflowId'] ?? '',
      ...(scope ? { scope } : {}),
    });
  },
  icon: IconName.Workflow,
  Content: IdentifierCrumbContent,
};

export const stateCrumb: CrumbFragment = {
  kind: 'list',
  resource: 'state',
  label: 'State',
  icon: IconName.Database,
};

export const stateObjectCrumb: CrumbFragment = {
  kind: 'detail',
  resource: 'state',
  label: (params) => params['virtualObject'] ?? '',
  icon: IconName.Box,
};

export const servicesCrumb: CrumbFragment = {
  kind: 'list',
  resource: 'services',
  label: 'Services',
  icon: IconName.Box,
};

export const serviceCrumb: CrumbFragment = {
  kind: 'detail',
  resource: 'services',
  label: (params) => params['service'] ?? '',
  icon: IconName.Box,
};

export const deploymentsCrumb: CrumbFragment = {
  kind: 'list',
  resource: 'deployments',
  label: 'Deployments',
  icon: IconName.Http,
};

export const deploymentCrumb: CrumbFragment = {
  kind: 'detail',
  resource: 'deployments',
  label: (params) => params['deployment'] ?? '',
  icon: IconName.Http,
  Content: DeploymentCrumbContent,
};

export const introspectionCrumb: CrumbFragment = {
  kind: 'list',
  resource: 'introspection',
  label: 'Introspection',
  icon: IconName.ScanSearch,
};

export const limitRulesCrumb: CrumbFragment = {
  kind: 'list',
  resource: 'limit-rules',
  label: 'Rules',
  icon: IconName.Filters,
};

export const limitCountersCrumb: CrumbFragment = {
  kind: 'list',
  resource: 'limit-counters',
  label: 'Limit counters',
  icon: IconName.Gauge,
};

export const vqueuesCrumb: CrumbFragment = {
  kind: 'list',
  resource: 'vqueues',
  label: 'VQueues',
  icon: IconName.Layers,
};

export const vqueueCrumb: CrumbFragment = {
  kind: 'detail',
  resource: 'vqueues',
  label: (params) => params['vqueueId'] ?? '',
  icon: IconName.Layers,
  Content: VQueueCrumbContent,
};

export function createBreadcrumbPages(options?: {
  patternPrefix?: string;
}): PageDefinition[] {
  const prefix = options?.patternPrefix ?? '';
  return [
    { pattern: `${prefix}/overview`, ...overviewCrumb },
    { pattern: `${prefix}/invocations`, ...invocationsCrumb },
    { pattern: `${prefix}/invocations/:id`, ...invocationCrumb },
    { pattern: `${prefix}/virtual-objects`, ...virtualObjectsCrumb },
    {
      pattern: `${prefix}/virtual-objects/:service/:key`,
      ...virtualObjectInstanceCrumb,
    },
    { pattern: `${prefix}/actors`, ...actorsCrumb },
    {
      pattern: `${prefix}/actors/:service/:key`,
      ...actorKeyCrumb,
    },
    { pattern: `${prefix}/workflows`, ...workflowsCrumb },
    {
      pattern: `${prefix}/workflows/:service/:workflowId`,
      ...workflowRunCrumb,
    },
    { pattern: `${prefix}/services`, ...servicesCrumb },
    { pattern: `${prefix}/services/:service`, ...serviceCrumb },
    { pattern: `${prefix}/deployments`, ...deploymentsCrumb },
    { pattern: `${prefix}/deployments/:deployment`, ...deploymentCrumb },
    { pattern: `${prefix}/state`, ...stateCrumb },
    { pattern: `${prefix}/state/:virtualObject`, ...stateObjectCrumb },
    { pattern: `${prefix}/introspection`, ...introspectionCrumb },
    { pattern: `${prefix}/flow-control/rules`, ...limitRulesCrumb },
    {
      pattern: `${prefix}/flow-control/counters`,
      ...limitCountersCrumb,
    },
    {
      pattern: `${prefix}/flow-control/vqueues`,
      ...vqueuesCrumb,
    },
    {
      pattern: `${prefix}/flow-control/vqueues/:vqueueId`,
      ...vqueueCrumb,
    },
  ];
}

export const BREADCRUMB_PAGES: PageDefinition[] = createBreadcrumbPages();
