import { InvocationBatchActions } from '@restate/features-batch-operations';
import { ViewInInvocationsLink } from '@restate/features-invocation-ui';
import { ScanMenu } from '@restate/features-invocations-route';
import { ContentPanelToolbar, RefreshButton } from '@restate/ui-content-panel';
import type { useInvocationsTab } from './useInvocationsTab';

export function InvocationsTabToolbar({
  invocationsTab,
}: {
  invocationsTab: ReturnType<typeof useInvocationsTab>;
}) {
  const { list, summary, isRefreshing, scan, setScan } = invocationsTab;
  return (
    <ContentPanelToolbar variant="actions">
      <ViewInInvocationsLink
        href={invocationsTab.invocationsPageHref}
        className="max-md:hidden"
      />
      {scan && <ScanMenu scan={scan} onScanChange={setScan} />}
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
