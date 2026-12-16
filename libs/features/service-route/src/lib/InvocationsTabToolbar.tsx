import { InvocationBatchActions } from '@restate/features-batch-operations';
import { ViewInInvocationsLink } from '@restate/features-invocation-ui';
import { ContentPanelToolbar, RefreshButton } from '@restate/ui-content-panel';
import type { useInvocationsTab } from './useInvocationsTab';

export function InvocationsTabToolbar({
  invocationsTab,
}: {
  invocationsTab: ReturnType<typeof useInvocationsTab>;
}) {
  const { list, summary, isRefreshing } = invocationsTab;
  return (
    <ContentPanelToolbar variant="actions">
      <ViewInInvocationsLink
        href={invocationsTab.invocationsPageHref}
        className="max-md:hidden"
      />
      <InvocationBatchActions
        filters={invocationsTab.filters}
        invocationIds={Array.from(invocationsTab.selectedInvocationIds)}
        schema={invocationsTab.schema}
        totalCount={invocationsTab.total}
        totalCountLabel={invocationsTab.totalLabel}
      />
      <RefreshButton
        isFetching={isRefreshing || summary.isFetching}
        label="Refresh invocations"
        busyLabel="Refreshing invocations"
        onClick={() => void list.refetch()}
      />
    </ContentPanelToolbar>
  );
}
