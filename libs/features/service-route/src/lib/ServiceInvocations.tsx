import type { components } from '@restate/data-access-admin-api-spec';
import { useMemo } from 'react';
import { InvocationsTab } from './InvocationsTab';
import { SERVICE_INVOCATION_COLUMNS } from './InvocationsPanelTable';
import { useInvocationsTab } from './useInvocationsTab';

type FilterItem = components['schemas']['InvocationV2FilterItem'];

export function useServiceInvocationsTab(
  service: string,
  handler: string | undefined,
  isActive: boolean,
) {
  const baseFilters = useMemo<FilterItem[]>(
    () => [
      {
        field: 'target_service_name',
        type: 'STRING_LIST',
        operation: 'IN',
        value: [service],
      },
      ...(handler
        ? [
            {
              field: 'target_handler_name',
              type: 'STRING_LIST',
              operation: 'IN',
              value: [handler],
            } satisfies FilterItem,
          ]
        : []),
    ],
    [service, handler],
  );
  return useInvocationsTab(baseFilters, {
    enabled: Boolean(service),
    isActive,
  });
}

export function ServiceInvocations({
  service,
  handler,
  invocationsTab,
}: {
  service: string;
  handler?: string;
  invocationsTab: ReturnType<typeof useInvocationsTab>;
}) {
  return (
    <InvocationsTab
      ariaLabel={`Invocations of ${service}`}
      columns={SERVICE_INVOCATION_COLUMNS}
      invocationsTab={invocationsTab}
      emptyTitle="No invocations"
      emptyDescription={
        invocationsTab.statusFilter
          ? 'No invocations match the selected status.'
          : handler
            ? `Invocations of ${handler}() will appear here.`
            : 'Invocations of this service will appear here.'
      }
    />
  );
}
