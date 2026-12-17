import { ViewInInvocationsLink } from '@restate/features-invocation-ui';
import { InvocationResults } from '@restate/features-invocations-route';
import { SnapshotTimeProvider } from '@restate/util-snapshot-time';
import type { ComponentProps } from 'react';
import { useSearchParams } from 'react-router';
import { InvocationsPanelTable } from './InvocationsPanelTable';
import { InvocationsTabToolbar } from './InvocationsTabToolbar';

export function InvocationsTab(
  props: ComponentProps<typeof InvocationsPanelTable>,
) {
  const [searchParams] = useSearchParams();
  const { invocationsTab } = props;
  const { summary, rowsSnapshot } = invocationsTab;
  return (
    <>
      <InvocationsTabToolbar invocationsTab={invocationsTab} />
      <SnapshotTimeProvider lastSnapshot={rowsSnapshot}>
        <InvocationResults
          summary={summary}
          searchParams={searchParams}
          mobileAction={
            <ViewInInvocationsLink href={invocationsTab.invocationsPageHref} />
          }
          table={<InvocationsPanelTable {...props} />}
        />
      </SnapshotTimeProvider>
    </>
  );
}
