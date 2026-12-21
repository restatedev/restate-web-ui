import { useListDeployments } from '@restate/data-access-admin-api-hooks';
import type { Service } from '@restate/data-access-admin-api-spec';
import {
  LatestBadge,
  Revision,
  StagedBadge,
  VersionId,
  useDeploymentLabel,
} from '@restate/features-deployment';
import { useRestateContext } from '@restate/features-restate-context';
import { ServiceType } from '@restate/features-service';
import { ServiceTarget } from '@restate/features-service-target';
import { EmptyState } from '@restate/ui-empty-state';
import { IconName } from '@restate/ui-icons';
import { Cell, PanelTable, type PanelTableColumn } from '@restate/ui-table';
import { serviceHref } from '@restate/util-panel';
import { useMemo } from 'react';
import { TruncateWithTooltip } from '@restate/ui-tooltip';

type ColumnId = 'service' | 'revision';
interface ServiceRow {
  id: string;
  service: Service;
  revision?: number;
  latestRevision?: number;
  latestDeploymentId?: string;
}

const COLUMNS = [
  { id: 'service', name: 'Service', isRowHeader: true, minWidth: 320 },
  { id: 'revision', name: 'Revision', width: 340 },
] satisfies PanelTableColumn<ColumnId>[];

function LatestNote({
  prefix,
  deploymentId,
  revision,
}: {
  prefix: string;
  deploymentId?: string;
  revision: number;
}) {
  const { name, versionId } = useDeploymentLabel(deploymentId);
  if (!name) {
    return (
      <span className="truncate text-2xs text-muted">
        {prefix} rev. {revision}
      </span>
    );
  }
  return (
    <span className="flex min-w-0 text-2xs whitespace-nowrap text-muted">
      <span className="shrink-0">{prefix}</span>
      {versionId ? (
        <span className="ml-1 min-w-0 font-mono">
          <VersionId value={versionId} hideCopy />
        </span>
      ) : (
        <TruncateWithTooltip hideCopy containerClassName="ml-1 min-w-0">
          {name}
        </TruncateWithTooltip>
      )}
      <span className="shrink-0">, rev. {revision}</span>
    </span>
  );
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
  const { baseUrl } = useRestateContext();
  const { data: deploymentsData } = useListDeployments();
  const rows = useMemo<ServiceRow[]>(() => {
    const served = deploymentsData?.deployments.get(deploymentId)?.services;
    return services.map((service) => ({
      id: service.name,
      service,
      revision: served?.find(({ name }) => name === service.name)?.revision,
      latestRevision: deploymentsData?.services.get(service.name)
        ?.latestRevision,
      latestDeploymentId: deploymentsData?.services.get(service.name)
        ?.latestDeploymentId,
    }));
  }, [deploymentId, deploymentsData, services]);

  return (
    <PanelTable
      aria-label={`Services of deployment ${deploymentId}`}
      columns={COLUMNS}
      columnWidthsStorageKey="deployment-services-user-col-widths"
      items={rows}
      isLoading={isPending}
      error={error}
      numOfRows={4}
      bodyDependencies={[rows, baseUrl]}
      getRowHref={(rowId) => serviceHref(baseUrl, { service: String(rowId) })}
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
                      href: serviceHref(baseUrl, { service: row.service.name }),
                      ariaLabel: `Open service ${row.service.name}`,
                    },
                  }}
                  density="tight"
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
        const isLatest =
          row.revision !== undefined && row.revision === row.latestRevision;
        const isNewer =
          row.revision !== undefined &&
          row.latestRevision !== undefined &&
          row.revision > row.latestRevision;
        if (column.id === 'revision') {
          return (
            <Cell>
              <div className="flex min-w-0 items-center gap-1.5">
                {row.revision !== undefined && (
                  <Revision revision={row.revision} />
                )}
                {isLatest ? (
                  <LatestBadge />
                ) : isNewer ? (
                  <>
                    <StagedBadge />
                    {row.latestRevision !== undefined && (
                      <LatestNote
                        prefix="latest is"
                        deploymentId={row.latestDeploymentId}
                        revision={row.latestRevision}
                      />
                    )}
                  </>
                ) : row.latestRevision !== undefined ? (
                  <LatestNote
                    prefix="superseded by"
                    deploymentId={row.latestDeploymentId}
                    revision={row.latestRevision}
                  />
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
