import type { components } from '@restate/data-access-admin-api-spec';
import {
  DEPLOYMENT_INVOCATION_COLUMNS,
  InvocationsTab,
  useInvocationsTab,
} from '@restate/features-service-route';
import { useMemo } from 'react';

type FilterItem = components['schemas']['InvocationV2FilterItem'];

export function useDeploymentInvocationsTab(
  deploymentId: string,
  isActive: boolean,
) {
  const baseFilters = useMemo<FilterItem[]>(
    () => [
      {
        field: 'deployment',
        type: 'STRING_LIST',
        operation: 'IN',
        value: [deploymentId],
      },
    ],
    [deploymentId],
  );
  return useInvocationsTab(baseFilters, {
    enabled: Boolean(deploymentId),
    isActive,
  });
}

export function DeploymentInvocations({
  deploymentId,
  invocationsTab,
}: {
  deploymentId: string;
  invocationsTab: ReturnType<typeof useInvocationsTab>;
}) {
  return (
    <InvocationsTab
      ariaLabel={`Invocations pinned to deployment ${deploymentId}`}
      columns={DEPLOYMENT_INVOCATION_COLUMNS}
      invocationsTab={invocationsTab}
      emptyTitle="No pinned invocations"
      emptyDescription={
        invocationsTab.statusFilter
          ? 'No pinned invocations match the selected status.'
          : 'Invocations pinned to this deployment will appear here.'
      }
    />
  );
}
