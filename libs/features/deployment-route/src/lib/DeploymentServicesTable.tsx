import {
  useListDeployments,
  useServiceRoutes,
  type DeploymentServiceRoutes,
} from '@restate/data-access-admin-api-hooks';
import type { Service } from '@restate/data-access-admin-api-spec';
import { DeploymentRoutesBadges, Revision } from '@restate/features-deployment';
import { useRestateContext } from '@restate/features-restate-context';
import { ServiceType } from '@restate/features-service';
import { ServiceTarget } from '@restate/features-service-target';
import { Badge } from '@restate/ui-badge';
import { EmptyState } from '@restate/ui-empty-state';
import { IconName } from '@restate/ui-icons';
import { Cell, PanelTable, type PanelTableColumn } from '@restate/ui-table';
import { serviceHref } from '@restate/util-panel';
import { useMemo } from 'react';
import { useNavigate } from 'react-router';

type ColumnId = 'service' | 'routes' | 'revision';
interface ServiceRow {
  id: string;
  service: Service;
  revision?: number;
  latestRevision?: number;
  defaultRevision?: number;
  routes?: DeploymentServiceRoutes;
}

const COLUMNS = [
  { id: 'service', name: 'Service', isRowHeader: true, minWidth: 320 },
  { id: 'routes', name: 'Routes', width: 200 },
  { id: 'revision', name: 'Revision', width: 220 },
] satisfies PanelTableColumn<ColumnId>[];

export function getServiceRowTag(routes?: DeploymentServiceRoutes) {
  return routes && !routes.servesDefault ? routes.tags[0] : undefined;
}

export function getSupersedingRevision({
  routes,
  defaultRevision,
}: Pick<ServiceRow, 'routes' | 'defaultRevision'>) {
  const isRouted = Boolean(routes?.servesDefault || routes?.tags.length);
  return isRouted ? undefined : defaultRevision;
}

export function DeploymentServicesTable({
  deploymentId,
  services,
  isPending,
  error,
}: {
  deploymentId: string;
  services: Service[];
  isPending: boolean;
  error: Error | null;
}) {
  const { baseUrl, supportsDeploymentTags } = useRestateContext();
  const navigate = useNavigate();
  const { data: deploymentsData } = useListDeployments();
  const { byService, byDeployment, allTags } = useServiceRoutes();
  const showsRoutes = supportsDeploymentTags || allTags.length > 0;
  const columns = useMemo(
    () => (showsRoutes ? COLUMNS : COLUMNS.filter(({ id }) => id !== 'routes')),
    [showsRoutes],
  );
  const rows = useMemo<ServiceRow[]>(() => {
    const served = deploymentsData?.deployments.get(deploymentId)?.services;
    const deploymentRoutes = byDeployment.get(deploymentId);
    return services.map((service) => ({
      id: service.name,
      service,
      revision: served?.find(({ name }) => name === service.name)?.revision,
      latestRevision: deploymentsData?.services.get(service.name)
        ?.sortedRevisions[0],
      defaultRevision: byService.get(service.name)?.defaultRoute?.revision,
      routes: deploymentRoutes?.get(service.name),
    }));
  }, [byDeployment, byService, deploymentId, deploymentsData, services]);
  const hrefOf = (row: ServiceRow) =>
    serviceHref(baseUrl, {
      service: row.service.name,
      tag: getServiceRowTag(row.routes),
    });

  return (
    <PanelTable
      aria-label={`Services of deployment ${deploymentId}`}
      columns={columns}
      items={rows}
      isLoading={isPending}
      error={error}
      numOfRows={4}
      bodyDependencies={[rows, baseUrl]}
      onRowAction={(rowId) => {
        const row = rows.find(({ id }) => id === rowId);
        if (row) {
          navigate(hrefOf(row));
        }
      }}
      rowClassName="cursor-pointer [content-visibility:auto]"
      emptyPlaceholder={
        <EmptyState
          icon={IconName.Box}
          title="No services"
          description="This deployment does not expose any service."
        />
      }
      renderCell={(row, column) => {
        if (column.id === 'service') {
          return (
            <Cell overflow="visible">
              <div className="flex min-w-0 items-center gap-2">
                <ServiceTarget
                  service={row.service.name}
                  serviceType={row.service.ty}
                  links={{
                    service: {
                      href: hrefOf(row),
                      ariaLabel: `Open service ${row.service.name}`,
                    },
                  }}
                  density="default"
                  className="min-w-0 flex-[0_1_auto]"
                />
                {row.service.ty && (
                  <ServiceType
                    type={row.service.ty}
                    variant="subtle"
                    className="ml-auto"
                  />
                )}
              </div>
            </Cell>
          );
        }
        if (column.id === 'routes') {
          return (
            <Cell>
              <DeploymentRoutesBadges
                servesDefault={row.routes?.servesDefault}
                tags={row.routes?.tags ?? []}
                className="flex-nowrap"
              />
            </Cell>
          );
        }
        if (column.id === 'revision') {
          if (showsRoutes) {
            const supersedingRevision = getSupersedingRevision(row);
            return (
              <Cell>
                <div className="flex min-w-0 items-center gap-1.5">
                  {row.revision !== undefined && (
                    <Revision revision={row.revision} />
                  )}
                  {supersedingRevision !== undefined && (
                    <span className="truncate text-2xs text-muted">
                      superseded by rev. {supersedingRevision}
                    </span>
                  )}
                </div>
              </Cell>
            );
          }
          const isLatest =
            row.revision !== undefined && row.revision === row.latestRevision;
          return (
            <Cell>
              <div className="flex min-w-0 items-center gap-1.5">
                {row.revision !== undefined && (
                  <Revision revision={row.revision} />
                )}
                {isLatest ? (
                  <Badge size="xs" intent="info">
                    Latest
                  </Badge>
                ) : row.latestRevision !== undefined ? (
                  <span className="truncate text-2xs text-muted">
                    superseded by rev. {row.latestRevision}
                  </span>
                ) : null}
              </div>
            </Cell>
          );
        }
        return <Cell />;
      }}
    />
  );
}
