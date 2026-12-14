import { useListDeployments } from '@restate/data-access-admin-api-hooks';
import type { Handler, ServiceType } from '@restate/data-access-admin-api-spec';
import {
  ContentPanel,
  ContentPanelBody,
  ContentPanelSection,
  type ContentPanelTabs,
  isTabStateParam,
} from '@restate/ui-content-panel';
import { formatNumber } from '@restate/util-intl';
import { useMemo, type ReactNode } from 'react';
import { ServiceDeploymentsTable } from './ServiceDeploymentsTable';
import { ServiceHandlersTable } from './ServiceHandlersTable';
import { InvocationsTabLabel } from './InvocationsTabLabel';
import {
  ServiceInvocations,
  useServiceInvocationsTab,
} from './ServiceInvocations';
import { ServicePlaygroundEmbed } from '@restate/features-service';
import { useRestateContext } from '@restate/features-restate-context';
import {
  sessionObjectsHref,
  VirtualObjectInstances,
} from '@restate/features-virtual-objects-route';
import { WorkflowRuns } from '@restate/features-workflows-route';
import { tv } from '@restate/util-styles';
import {
  keyedServiceTab,
  TAB_QUERY_PARAM,
  type KeyedServiceTab,
  type ServiceTab,
} from './serviceTabs';
import { Skeleton } from '@restate/ui-loading';

const panelStyles = tv({
  variants: {
    hasFilterToolbar: {
      true: 'max-md:[&_[data-cp-slot=toolbar]]:basis-full md:[&_[data-cp-slot=toolbar]]:min-w-[min(28rem,40vw)]',
    },
  },
});

const KEYED_TAB_LABELS: Record<KeyedServiceTab, string> = {
  runs: 'Workflow runs',
  instances: 'Virtual Objects',
};

export {
  serviceTabFromSearch,
  serviceTabHref,
  type ServiceTab,
} from './serviceTabs';

function TabLabel({
  children,
  count,
  isPending,
}: {
  children: ReactNode;
  count?: number;
  isPending: boolean;
}) {
  return (
    <span className="flex items-center gap-1.5">
      {children}
      {count !== undefined ? (
        <span className="rounded bg-muted px-1 py-px text-2xs font-medium text-muted tabular-nums">
          {formatNumber(count, true)}
        </span>
      ) : isPending ? (
        <Skeleton className="h-3 w-5" />
      ) : null}
    </span>
  );
}

export function ServiceDetails({
  service,
  serviceType,
  handlers,
  selectedHandler,
  isServicePublic,
  isSessionObject,
  hasPlayground,
  tab,
  isPending,
  error,
}: {
  service: string;
  serviceType?: ServiceType;
  handlers: Handler[];
  selectedHandler?: string;
  isServicePublic: boolean;
  isSessionObject: boolean;
  hasPlayground: boolean;
  tab: ServiceTab;
  isPending: boolean;
  error: Error | null;
}) {
  const { baseUrl } = useRestateContext();
  const { data: deploymentsData } = useListDeployments();
  const deploymentsCount = useMemo(() => {
    const serviceDeployments = deploymentsData?.services.get(service);
    if (!deploymentsData) {
      return undefined;
    }
    if (!serviceDeployments) {
      return 0;
    }
    return serviceDeployments.sortedRevisions.reduce(
      (total, revision) =>
        total + (serviceDeployments.deployments[revision]?.length ?? 0),
      0,
    );
  }, [deploymentsData, service]);
  const keyedTab =
    keyedServiceTab(serviceType) ??
    (!serviceType && (tab === 'runs' || tab === 'instances') ? tab : undefined);
  const sessionObjectsTabHref = isSessionObject
    ? `${sessionObjectsHref(baseUrl)}?${new URLSearchParams({ service })}`
    : undefined;
  const keyedBodyTab = sessionObjectsTabHref ? undefined : keyedTab;
  const activeTab =
    ((tab === 'runs' || tab === 'instances') && tab !== keyedBodyTab) ||
    (tab === 'playground' && !hasPlayground)
      ? 'invocations'
      : tab;
  const invocationsTab = useServiceInvocationsTab(
    service,
    selectedHandler,
    activeTab === 'invocations',
  );
  const { tabBadge, isTabBadgeLoading } = invocationsTab;
  const tabs = useMemo<ContentPanelTabs>(
    () => ({
      items: [
        {
          id: 'invocations',
          label: (
            <InvocationsTabLabel
              badge={tabBadge}
              isLoading={isTabBadgeLoading}
            />
          ),
        },
        ...(sessionObjectsTabHref
          ? [
              {
                id: 'instances',
                label: 'Session Objects',
                href: sessionObjectsTabHref,
              },
            ]
          : keyedTab
            ? [{ id: keyedTab, label: KEYED_TAB_LABELS[keyedTab] }]
            : []),
        {
          id: 'handlers',
          label: (
            <TabLabel
              count={isPending ? undefined : handlers.length}
              isPending={isPending}
            >
              Handlers
            </TabLabel>
          ),
        },
        {
          id: 'deployments',
          label: (
            <TabLabel
              count={deploymentsCount}
              isPending={deploymentsCount === undefined}
            >
              Deployments
            </TabLabel>
          ),
        },
        ...(hasPlayground ? [{ id: 'playground', label: 'Playground' }] : []),
      ],
      defaultId: 'invocations',
      queryParam: TAB_QUERY_PARAM,
      stateParams: isTabStateParam,
    }),
    [
      deploymentsCount,
      handlers.length,
      hasPlayground,
      isPending,
      keyedTab,
      sessionObjectsTabHref,
      tabBadge,
      isTabBadgeLoading,
    ],
  );

  return (
    <ContentPanel
      variant="details"
      className={panelStyles({
        hasFilterToolbar: Boolean(keyedTab) && activeTab === keyedTab,
      })}
      tabs={tabs}
    >
      {activeTab === 'invocations' ? (
        <ServiceInvocations
          service={service}
          handler={selectedHandler}
          invocationsTab={invocationsTab}
        />
      ) : activeTab === 'runs' ? (
        <WorkflowRuns service={service} />
      ) : activeTab === 'instances' ? (
        <VirtualObjectInstances service={service} />
      ) : (
        <ContentPanelBody bottomSpace={activeTab !== 'playground'}>
          <ContentPanelSection
            flush={activeTab !== 'playground'}
            fadeClassName={activeTab === 'playground' ? 'hidden' : undefined}
          >
            {activeTab === 'handlers' ? (
              <ServiceHandlersTable
                service={service}
                serviceType={serviceType}
                handlers={handlers}
                selectedHandler={selectedHandler}
                isServicePublic={isServicePublic}
                isPending={isPending}
                error={error}
              />
            ) : activeTab === 'deployments' ? (
              <ServiceDeploymentsTable service={service} />
            ) : (
              <ServicePlaygroundEmbed service={service} />
            )}
          </ContentPanelSection>
        </ContentPanelBody>
      )}
    </ContentPanel>
  );
}
