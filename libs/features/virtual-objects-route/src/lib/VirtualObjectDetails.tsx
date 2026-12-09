import type { components } from '@restate/data-access-admin-api-spec';
import { KeyedServiceState } from '@restate/features-state-object-route';
import type { VirtualObjectInstanceIdentity } from '@restate/features-virtual-object-instance';
import {
  ContentPanel,
  ContentPanelBody,
  ContentPanelSection,
  type ContentPanelTabs,
} from '@restate/ui-content-panel';
import { formatNumber } from '@restate/util-intl';
import {
  VirtualObjectInbox,
  VirtualObjectInvocations,
} from './VirtualObjectInbox';
import { useMemo } from 'react';
import { Skeleton } from '@restate/ui-loading';
import { useIsSessionObject } from '@restate/data-access-admin-api-hooks';
import { SessionObjectDatabase } from './SessionObjectDatabase';

type InboxResponse = components['schemas']['VirtualObjectInboxResponse'];
type InvocationsResponse =
  components['schemas']['VirtualObjectInvocationsResponse'];
export type VirtualObjectInstanceTab =
  | 'exclusive'
  | 'recent'
  | 'state'
  | 'database';

const TAB_QUERY_PARAM = 'tab';

function InboxTabLabel({
  count,
  isPending,
}: {
  count?: number;
  isPending: boolean;
}) {
  return (
    <span className="flex items-center gap-1.5">
      Inbox
      {count !== undefined ? (
        <span
          title={`${formatNumber(count)} inbox entries`}
          className="rounded bg-muted px-1 py-px text-2xs font-medium text-muted tabular-nums"
        >
          {formatNumber(count, true)}
        </span>
      ) : isPending ? (
        <Skeleton className="h-3 w-5" />
      ) : null}
    </span>
  );
}

export function virtualObjectInstanceTabFromSearch(
  searchParams: URLSearchParams,
): VirtualObjectInstanceTab {
  const tab = searchParams.get(TAB_QUERY_PARAM);
  if (tab === 'state') return 'state';
  if (tab === 'database') return 'database';
  return tab === 'exclusive' ? 'exclusive' : 'recent';
}

export function VirtualObjectDetails({
  identity,
  tab,
  deploymentId,
  inboxData,
  inboxDataUpdatedAt,
  inboxError,
  isInboxPending,
  invocationsData,
  invocationsDataUpdatedAt,
  invocationsError,
  areInvocationsPending,
}: {
  identity: VirtualObjectInstanceIdentity;
  tab: VirtualObjectInstanceTab;
  deploymentId?: string;
  inboxData?: InboxResponse;
  inboxDataUpdatedAt?: number;
  inboxError: Error | null;
  isInboxPending: boolean;
  invocationsData?: InvocationsResponse;
  invocationsDataUpdatedAt?: number;
  invocationsError: Error | null;
  areInvocationsPending: boolean;
}) {
  const inboxCount =
    inboxData?.inboxCount ??
    (inboxData && !inboxData.truncated
      ? (inboxData.rows?.length ?? 0)
      : undefined);
  const isSessionObject = useIsSessionObject(identity.service);
  const tabs = useMemo<ContentPanelTabs>(
    () => ({
      items: [
        { id: 'recent', label: 'Recent invocations' },
        {
          id: 'exclusive',
          label: (
            <InboxTabLabel count={inboxCount} isPending={isInboxPending} />
          ),
        },
        { id: 'state', label: 'State' },
        ...(isSessionObject ? [{ id: 'database', label: 'Database' }] : []),
      ],
      defaultId: 'recent',
      queryParam: TAB_QUERY_PARAM,
    }),
    [inboxCount, isInboxPending, isSessionObject],
  );

  return (
    <ContentPanel
      className="-mt-[calc(var(--cp-toolbar-tuck,0px)-1.5rem)]"
      tabs={tabs}
    >
      <ContentPanelBody bottomSpace>
        <ContentPanelSection flush>
          {tab === 'database' && isSessionObject ? (
            <SessionObjectDatabase identity={identity} />
          ) : tab === 'state' ? (
            <KeyedServiceState
              identity={identity}
              deploymentId={deploymentId}
              serviceType="virtual_object"
            />
          ) : tab === 'recent' ? (
            <VirtualObjectInvocations
              data={invocationsData}
              dataUpdatedAt={invocationsDataUpdatedAt}
              error={invocationsError}
              isPending={areInvocationsPending}
            />
          ) : (
            <VirtualObjectInbox
              identity={identity}
              data={inboxData}
              dataUpdatedAt={inboxDataUpdatedAt}
              error={inboxError}
              isPending={isInboxPending}
            />
          )}
        </ContentPanelSection>
      </ContentPanelBody>
    </ContentPanel>
  );
}
