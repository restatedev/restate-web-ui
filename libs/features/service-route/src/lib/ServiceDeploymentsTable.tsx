import {
  useListDeployments,
  useListDrainedDeployments,
  useServiceRoutes,
} from '@restate/data-access-admin-api-hooks';
import {
  Deployment,
  DeploymentRoutesBadges,
  DeploymentStatusBadge,
  getDeploymentLifecycleStatus,
  Revision,
  summarizeDeploymentRoutes,
  type DeploymentLifecycleStatus,
} from '@restate/features-deployment';
import { useRestateContext } from '@restate/features-restate-context';
import { Badge } from '@restate/ui-badge';
import { EmptyState } from '@restate/ui-empty-state';
import { IconName } from '@restate/ui-icons';
import { Cell, PanelTable, type PanelTableColumn } from '@restate/ui-table';
import { RelativeDate } from '@restate/ui-tooltip';
import { deploymentHref } from '@restate/util-panel';
import { useMemo } from 'react';
import { useNavigate } from 'react-router';
import { Skeleton } from '@restate/ui-loading';

type ColumnId = 'deployment' | 'revision' | 'routes' | 'status' | 'registered';
export interface ServiceDeploymentRow {
  id: string;
  deploymentId: string;
  revision: number;
  isLatest: boolean;
  servesDefault: boolean;
  tags: string[];
  status?: DeploymentLifecycleStatus;
}

const COLUMNS = [
  { id: 'deployment', name: 'Deployment', isRowHeader: true, minWidth: 320 },
  { id: 'revision', name: 'Revision', width: 160 },
  { id: 'routes', name: 'Routes', width: 200 },
  { id: 'status', name: 'Status', width: 120 },
  { id: 'registered', name: 'Registered', width: 150 },
] satisfies PanelTableColumn<ColumnId>[];

function routeRank({ servesDefault, tags, status }: ServiceDeploymentRow) {
  if (servesDefault) return 0;
  if (tags.length > 0) return 1;
  return status === 'drained' ? 3 : 2;
}

export function sortServiceDeploymentRows(rows: ServiceDeploymentRow[]) {
  return [...rows].sort(
    (a, b) => routeRank(a) - routeRank(b) || b.revision - a.revision,
  );
}

export function ServiceDeploymentsTable({ service }: { service: string }) {
  const { baseUrl, supportsDeploymentTags } = useRestateContext();
  const navigate = useNavigate();
  const { data, isPending, error } = useListDeployments();
  const {
    data: drainedDeploymentIds,
    isError: isStatusError,
    isPending: isStatusPending,
    fetchStatus: statusFetchStatus,
  } = useListDrainedDeployments();
  const {
    byService,
    byDeployment,
    isLoaded: areRoutesLoaded,
  } = useServiceRoutes();
  const hasTaggedRoutes = Boolean(byService.get(service)?.taggedRoutes.size);
  const showsRoutes = supportsDeploymentTags || hasTaggedRoutes;
  const isStatusUnavailable =
    isStatusError || (isStatusPending && statusFetchStatus === 'idle');
  const columns = useMemo(
    () =>
      COLUMNS.filter(
        (column) =>
          (column.id !== 'status' || !isStatusUnavailable) &&
          (column.id !== 'routes' || showsRoutes),
      ),
    [isStatusUnavailable, showsRoutes],
  );
  const rows = useMemo<ServiceDeploymentRow[]>(() => {
    const serviceDeployments = data?.services.get(service);
    if (!serviceDeployments) {
      return [];
    }
    const rows = serviceDeployments.sortedRevisions.flatMap((revision, index) =>
      (serviceDeployments.deployments[revision] ?? []).map((deploymentId) => {
        const deploymentRoutes = byDeployment.get(deploymentId);
        const serviceRoutes = deploymentRoutes?.get(service);
        const isDrained = drainedDeploymentIds?.has(deploymentId) ?? false;
        return {
          id: `${revision}:${deploymentId}`,
          deploymentId,
          revision,
          isLatest: index === 0,
          servesDefault: serviceRoutes?.servesDefault ?? false,
          tags: serviceRoutes?.tags ?? [],
          status: drainedDeploymentIds
            ? getDeploymentLifecycleStatus({
                isRouted: areRoutesLoaded
                  ? summarizeDeploymentRoutes(deploymentRoutes).isRouted
                  : !isDrained,
                isDrained,
              })
            : undefined,
        };
      }),
    );
    return showsRoutes ? sortServiceDeploymentRows(rows) : rows;
  }, [
    data,
    service,
    byDeployment,
    drainedDeploymentIds,
    areRoutesLoaded,
    showsRoutes,
  ]);

  return (
    <PanelTable
      aria-label={`Deployments of ${service}`}
      columns={columns}
      items={rows}
      isLoading={isPending}
      error={error}
      numOfRows={4}
      bodyDependencies={[rows, drainedDeploymentIds, isStatusPending]}
      rowDependencies={[drainedDeploymentIds, isStatusPending, data]}
      onRowAction={(rowId) => {
        const row = rows.find(({ id }) => id === rowId);
        if (row) {
          navigate(deploymentHref(baseUrl, { deployment: row.deploymentId }));
        }
      }}
      rowClassName="group cursor-pointer [content-visibility:auto]"
      emptyPlaceholder={
        <EmptyState
          icon={IconName.Http}
          title="No deployments"
          description="No deployment serves this service."
        />
      }
      renderCell={(row, column) => {
        if (column.id === 'deployment') {
          return (
            <Cell className="min-w-0">
              <Deployment
                deploymentId={row.deploymentId}
                showLink={false}
                showEndpointCopyButton
                className="w-max max-w-full min-w-0 text-[0.8125rem] font-medium text-tertiary"
              />
            </Cell>
          );
        }
        if (column.id === 'revision') {
          return (
            <Cell>
              <div className="flex items-center gap-1.5">
                <Revision revision={row.revision} />
                {!showsRoutes && row.isLatest && (
                  <Badge size="xs" intent="info">
                    Latest
                  </Badge>
                )}
              </div>
            </Cell>
          );
        }
        if (column.id === 'routes') {
          return (
            <Cell>
              <DeploymentRoutesBadges
                servesDefault={row.servesDefault}
                tags={row.tags}
                className="flex-nowrap"
              />
            </Cell>
          );
        }
        if (column.id === 'status') {
          return (
            <Cell>
              {row.status ? (
                <DeploymentStatusBadge status={row.status} />
              ) : isStatusPending ? (
                <Skeleton shape="pill" className="block h-5 w-16" />
              ) : null}
            </Cell>
          );
        }
        if (column.id === 'registered') {
          const createdAt = data?.deployments.get(row.deploymentId)?.created_at;
          return (
            <Cell>
              {createdAt ? (
                <RelativeDate date={createdAt} title="Registered at" />
              ) : null}
            </Cell>
          );
        }
        return <Cell />;
      }}
    />
  );
}
