import {
  getPrimaryServiceRoute,
  useListDeployments,
  useServiceCatalog,
  useServiceDetails,
  useServiceRoutes,
} from '@restate/data-access-admin-api-hooks';
import {
  isPublicHandler,
  isPublicService,
} from '@restate/data-access-admin-api-spec';
import { privateTargetNote, ServiceType } from '@restate/features-service';
import { ServiceTarget } from '@restate/features-service-target';
import { Badge } from '@restate/ui-badge';
import { Breadcrumbs } from '@restate/ui-breadcrumbs';
import { CardGrid } from '@restate/ui-card';
import { EmptyState } from '@restate/ui-empty-state';
import { ErrorBanner } from '@restate/ui-error';
import { Header } from '@restate/ui-header';
import { Icon, IconName } from '@restate/ui-icons';
import { HoverTooltip } from '@restate/ui-tooltip';
import {
  HANDLER_QUERY_PARAM,
  SERVICE_TAG_QUERY_PARAM,
} from '@restate/util-panel';
import { SnapshotTimeProvider } from '@restate/util-snapshot-time';
import { useMemo } from 'react';
import { useParams, useSearchParams } from 'react-router';
import { HandlerSelector } from './HandlerSelector';
import { ConfigurationCard, DeploymentCard } from './ServiceCards';
import { WarningChip } from './WarningChip';
import { formatPlurals } from '@restate/util-intl';
import { ServiceDetails, serviceTabFromSearch } from './ServiceDetails';
import { resolveServiceConfig } from './serviceConfig';
import { ServiceEditActions } from './ServiceEditActions';
import { ServiceRouteSelector } from './ServiceRouteSelector';

function Component() {
  const { service = '' } = useParams<{ service: string }>();
  const [searchParams] = useSearchParams();
  const tab = serviceTabFromSearch(searchParams);
  const requestedHandler = searchParams.get(HANDLER_QUERY_PARAM);
  const requestedTag = searchParams.get(SERVICE_TAG_QUERY_PARAM) || undefined;
  const { byService, isLoaded: areRoutesLoaded } = useServiceRoutes();
  const routes = byService.get(service);
  const tag =
    requestedTag ??
    (routes && !routes.defaultRoute
      ? getPrimaryServiceRoute(routes)?.tag
      : undefined);
  const { data, error, isPending, dataUpdatedAt } = useServiceDetails(service, {
    enabled: Boolean(service) && (Boolean(requestedTag) || areRoutesLoaded),
    refetchOnMount: true,
    staleTime: 0,
    tag,
  });
  const { dataUpdatedAt: deploymentsUpdatedAt } = useListDeployments();
  const { data: catalog } = useServiceCatalog();
  const handlers = data?.handlers ?? [];
  const handler = useMemo(
    () => handlers.find(({ name }) => name === requestedHandler),
    [handlers, requestedHandler],
  );
  const config = resolveServiceConfig(data, handler);
  const isHandlerMode = Boolean(handler);
  const isPrivate = !isPending && config.public.value === false;
  const hasPlayground = handler
    ? isPublicHandler(data, handler)
    : isPublicService(data ?? catalog.get(service));
  const isKeyed = data?.ty === 'VirtualObject' || data?.ty === 'Workflow';
  const schemaWarnings = data?.info ?? [];

  return (
    <SnapshotTimeProvider
      lastSnapshot={Math.max(dataUpdatedAt, deploymentsUpdatedAt)}
    >
      <div className="flex min-h-0 flex-1 flex-col pt-4 [--cp-toolbar-top:5rem] [--cp-toolbar-tuck:5rem] max-md:[--cp-toolbar-top:calc(0.75rem+var(--header-height,3.5rem)+0.5rem)] max-md:[--cp-toolbar-tuck:var(--cp-toolbar-top)]">
        <Header
          icon={IconName.Box}
          iconLabel="Service"
          className="min-w-0"
          trail={<Breadcrumbs variant="flat" />}
        >
          <ServiceTarget
            service={service}
            serviceType={data?.ty}
            showHandler={false}
            links={false}
            variant="header"
            className="min-w-0 flex-[0_1_auto]"
          >
            <HandlerSelector handlers={handlers} selected={handler?.name} />
          </ServiceTarget>
          {data?.ty && <ServiceType type={data.ty} className="shrink-0" />}
          {routes && (routes.taggedRoutes.size > 0 || tag) && (
            <ServiceRouteSelector routes={routes} selectedTag={tag} />
          )}
          {isPrivate && (
            <HoverTooltip
              content={privateTargetNote(isHandlerMode ? 'handler' : 'service')}
              className="shrink-0"
              contentClassName="max-w-64 break-normal"
            >
              <Badge intent="warning" size="sm" className="gap-1">
                <Icon name={IconName.EyeOff} size="xs" />
                Private
              </Badge>
            </HoverTooltip>
          )}
          {schemaWarnings.length > 0 && (
            <WarningChip
              label={`${schemaWarnings.length} ${formatPlurals(
                schemaWarnings.length,
                { one: 'warning', other: 'warnings' },
              )}`}
              title="Schema warnings"
              messages={schemaWarnings.map((warning) => warning.message)}
              className="h-6 shrink-0 text-xs"
            />
          )}
          <div className="ml-auto flex shrink-0 items-center">
            <ServiceEditActions
              service={service}
              tag={tag}
              isReadonly={isHandlerMode}
            />
          </div>
        </Header>
        {error && !data ? (
          <div className="px-5 py-20">
            <EmptyState
              icon={IconName.TriangleAlert}
              intent="danger"
              title="Couldn’t load this service"
            >
              <ErrorBanner error={error} className="w-full" />
            </EmptyState>
          </div>
        ) : (
          <>
            <CardGrid columns={2} className="relative z-40 mx-5 mt-3">
              <DeploymentCard
                service={service}
                deploymentId={data?.deployment_id}
                revision={data?.revision}
                tag={tag}
              />
              <ConfigurationCard
                service={service}
                config={config}
                isWorkflow={data?.ty === 'Workflow'}
                isKeyed={isKeyed}
                handlers={handlers}
                revision={data?.revision}
                isPending={isPending}
                isReadonly={isHandlerMode}
              />
            </CardGrid>
            <ServiceDetails
              service={service}
              serviceType={data?.ty}
              handlers={handlers}
              selectedHandler={handler?.name}
              isServicePublic={data?.public !== false}
              hasPlayground={hasPlayground}
              tab={tab}
              isPending={isPending}
              error={error}
              tag={tag}
            />
          </>
        )}
      </div>
    </SnapshotTimeProvider>
  );
}

export const serviceRoute = { Component };
