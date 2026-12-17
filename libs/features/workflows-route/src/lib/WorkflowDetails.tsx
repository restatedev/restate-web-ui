import type { components } from '@restate/data-access-admin-api-spec';
import { KeyedServiceState } from '@restate/features-state-object-route';
import type { WorkflowRunIdentity } from '@restate/features-workflow-run';
import {
  ContentPanel,
  ContentPanelBody,
  ContentPanelSection,
  type ContentPanelTabs,
} from '@restate/ui-content-panel';
import { formatNumber } from '@restate/util-intl';
import { useMemo } from 'react';
import { KeyInvocationsToolbar } from '@restate/features-invocation-ui';
import { WorkflowInteractionTooltip } from './WorkflowInteractionTooltip';
import { WorkflowInvocationsTable } from './WorkflowInvocationsTable';
import { Skeleton } from '@restate/ui-loading';

type WorkflowRunDetailsResponse =
  components['schemas']['WorkflowRunDetailsResponse'];
export type WorkflowRunTab = 'recent' | 'state';

const TAB_QUERY_PARAM = 'tab';

export function workflowRunTabFromSearch(
  searchParams: URLSearchParams,
): WorkflowRunTab {
  const tab = searchParams.get(TAB_QUERY_PARAM);
  return tab === 'state' ? 'state' : 'recent';
}

function InteractionsTabLabel({
  data,
  isPending,
}: {
  data?: WorkflowRunDetailsResponse;
  isPending: boolean;
}) {
  const count = data?.recentInvocations.length;
  const isTruncated = data?.recentInvocationsTruncated ?? false;
  return (
    <span className="flex items-center gap-1.5">
      <WorkflowInteractionTooltip variant="tab">
        Interactions
      </WorkflowInteractionTooltip>
      {count !== undefined ? (
        <span
          title={
            isTruncated
              ? `At least ${formatNumber(count)} retained interactions`
              : `${formatNumber(count)} retained interactions`
          }
          className="rounded bg-muted px-1 py-px text-2xs font-medium text-muted tabular-nums"
        >
          {formatNumber(count, true)}
          {isTruncated ? '+' : ''}
        </span>
      ) : isPending ? (
        <Skeleton className="h-3 w-5" />
      ) : null}
    </span>
  );
}

export function WorkflowDetails({
  identity,
  tab,
  deploymentId,
  data,
  error,
  isPending,
  isFetching,
  onRefresh,
}: {
  identity: WorkflowRunIdentity;
  tab: WorkflowRunTab;
  deploymentId?: string;
  data?: WorkflowRunDetailsResponse;
  error: Error | null;
  isFetching: boolean;
  onRefresh: VoidFunction;
  isPending: boolean;
}) {
  const tabs = useMemo<ContentPanelTabs>(
    () => ({
      items: [
        {
          id: 'recent',
          label: <InteractionsTabLabel data={data} isPending={isPending} />,
        },
        { id: 'state', label: 'State' },
      ],
      defaultId: 'recent',
      queryParam: TAB_QUERY_PARAM,
    }),
    [data, isPending],
  );

  return (
    <ContentPanel variant="details" tabs={tabs}>
      {tab === 'recent' && (
        <KeyInvocationsToolbar
          identity={{
            service: identity.service,
            key: identity.id,
            scope: identity.scope,
          }}
          isFetching={isFetching}
          onRefresh={onRefresh}
          label="Refresh interactions"
        />
      )}
      <ContentPanelBody bottomSpace>
        <ContentPanelSection flush>
          {tab === 'recent' ? (
            <WorkflowInvocationsTable
              ariaLabel="Workflow interactions"
              rows={data?.recentInvocations ?? []}
              isPending={isPending}
              error={error}
              truncated={data?.recentInvocationsTruncated}
              emptyTitle="No interactions yet"
              emptyDescription="Calls to other handlers will appear here."
            />
          ) : (
            <KeyedServiceState
              identity={{
                service: identity.service,
                key: identity.id,
                scope: identity.scope,
              }}
              deploymentId={deploymentId}
              serviceType="workflow"
            />
          )}
        </ContentPanelSection>
      </ContentPanelBody>
    </ContentPanel>
  );
}
