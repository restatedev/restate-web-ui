import {
  isSessionObjectService,
  useGetVirtualObjectInbox,
  useGetVirtualObjectInvocations,
  useGetVirtualObjectLock,
  useGetVirtualObjectStats,
  useServiceDetails,
} from '@restate/data-access-admin-api-hooks';
import { vqueuesForVirtualObjectInstanceHref } from '@restate/features-limits-route';
import { useRestateContext } from '@restate/features-restate-context';
import { ServiceTarget } from '@restate/features-service-target';
import { Breadcrumbs } from '@restate/ui-breadcrumbs';
import { CardGrid } from '@restate/ui-card';
import {
  ContentPanel,
  ContentPanelBody,
  ContentPanelSection,
  ContentPanelToolbar,
  type ContentPanelTabs,
} from '@restate/ui-content-panel';
import { EmptyState } from '@restate/ui-empty-state';
import { ErrorBanner } from '@restate/ui-error';
import { Header } from '@restate/ui-header';
import { IconName } from '@restate/ui-icons';
import { SegmentedControl } from '@restate/ui-tabs';
import { SnapshotTimeProvider } from '@restate/util-snapshot-time';
import { useMemo } from 'react';
import { useParams, useSearchParams } from 'react-router';
import { getViewNames } from './sessionObjects';
import {
  SessionObjectDatabase,
  SessionObjectDatabaseCard,
  useSessionObjectTables,
} from './SessionObjectDatabase';
import {
  VirtualObjectInbox,
  VirtualObjectInvocations,
} from './VirtualObjectInbox';
import { VirtualObjectLockHero } from './VirtualObjectLockHero';
import { VirtualObjectStatsCard } from './VirtualObjectStatsCard';

type Tab = 'activity' | 'database' | 'inbox';
const TAB_QUERY_PARAM = 'tab';
const CALLS_QUERY_PARAM = 'calls';

type Calls = 'without-read-only' | 'all';

const CALLS_OPTIONS = [
  { value: 'without-read-only', label: 'Without read-only' },
  { value: 'all', label: 'All invocations' },
] satisfies { value: Calls; label: string }[];

function tabFromSearch(searchParams: URLSearchParams): Tab {
  const tab = searchParams.get(TAB_QUERY_PARAM);
  return tab === 'database' || tab === 'inbox' ? tab : 'activity';
}

function Component() {
  const { service = '', key = '' } = useParams<{
    service: string;
    key: string;
  }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const { baseUrl } = useRestateContext();
  const tab = tabFromSearch(searchParams);
  const identity = useMemo(() => ({ service, key }), [key, service]);
  const {
    data: serviceMetadata,
    error,
    isPending,
  } = useServiceDetails(service, { enabled: Boolean(service) });
  const isUnavailable =
    !isPending && !isSessionObjectService(serviceMetadata ?? undefined);
  const views = useMemo(
    () => getViewNames(serviceMetadata ?? undefined),
    [serviceMetadata],
  );
  const calls: Calls =
    searchParams.get(CALLS_QUERY_PARAM) === 'all' ? 'all' : 'without-read-only';
  const excludedHandlers = useMemo(
    () => (calls === 'all' ? [] : Array.from(views).sort()),
    [calls, views],
  );
  const setCalls = (value: Calls) =>
    setSearchParams(
      (params) => {
        const next = new URLSearchParams(params);
        if (value === 'all') {
          next.set(CALLS_QUERY_PARAM, 'all');
        } else {
          next.delete(CALLS_QUERY_PARAM);
        }
        return next;
      },
      { replace: true },
    );
  const live = {
    refetchOnMount: true,
    refetchOnWindowFocus: false,
    staleTime: 0,
  } as const;
  const { data: lockData, dataUpdatedAt: lockDataUpdatedAt } =
    useGetVirtualObjectLock(service, key, undefined, live);
  const { data: statsData, refetch: refetchStats } = useGetVirtualObjectStats(
    service,
    key,
    undefined,
    live,
  );
  const invocations = useGetVirtualObjectInvocations(
    service,
    key,
    undefined,
    { ...live, enabled: tab === 'activity' && !isPending },
    excludedHandlers,
  );
  const inbox = useGetVirtualObjectInbox(service, key, undefined, {
    ...live,
    enabled: tab === 'inbox',
  });
  const database = useSessionObjectTables(service, key, {
    enabled: tab === 'database',
  });

  const tabs = useMemo<ContentPanelTabs>(
    () => ({
      items: [
        { id: 'activity', label: 'Activity' },
        { id: 'database', label: 'Database' },
        { id: 'inbox', label: 'Inbox' },
      ],
      defaultId: 'activity',
      queryParam: TAB_QUERY_PARAM,
    }),
    [],
  );

  return (
    <SnapshotTimeProvider lastSnapshot={lockDataUpdatedAt}>
      <div className="flex min-h-0 flex-1 flex-col pt-4 [--cp-toolbar-top:5rem] [--cp-toolbar-tuck:5rem] max-md:[--cp-toolbar-top:calc(0.75rem+var(--header-height,3.5rem)+0.5rem)] max-md:[--cp-toolbar-tuck:var(--cp-toolbar-top)]">
        <Header
          icon={IconName.TableProperties}
          iconLabel="Session Object"
          className="min-w-0"
          trail={<Breadcrumbs variant="flat" />}
        >
          <ServiceTarget
            service={service}
            serviceKey={key}
            serviceType="VirtualObject"
            showHandler={false}
            variant="header"
            className="min-w-0"
          />
        </Header>
        <CardGrid
          distribution={lockData?.lockHolder ? '5-4-2' : 'equal'}
          className="relative z-40 mx-5 mt-3"
        >
          <VirtualObjectLockHero lockHolder={lockData?.lockHolder} />
          <SessionObjectDatabaseCard
            size={statsData?.state?.totalSize}
            tables={database.tables}
            isLoaded={database.isLoaded}
            error={database.error}
          />
          {statsData && (
            <VirtualObjectStatsCard
              stats={statsData}
              vqueuesHref={vqueuesForVirtualObjectInstanceHref(
                baseUrl,
                identity,
              )}
            />
          )}
        </CardGrid>
        {error ? (
          <div className="px-5 py-20">
            <EmptyState
              icon={IconName.TriangleAlert}
              intent="danger"
              title="Couldn’t load this Session Object"
            >
              <ErrorBanner error={error} className="w-full" />
            </EmptyState>
          </div>
        ) : isUnavailable ? (
          <div className="px-5 py-20">
            <EmptyState
              icon={IconName.Database}
              title="Session Object not found"
              description="The service may have been removed, or its handlers no longer keep a database."
            />
          </div>
        ) : (
          <ContentPanel
            className="-mt-[calc(var(--cp-toolbar-tuck,0px)-1.5rem)]"
            tabs={tabs}
          >
            <ContentPanelBody bottomSpace>
              <ContentPanelSection flush>
                {tab === 'database' ? (
                  <SessionObjectDatabase
                    service={service}
                    objectKey={key}
                    tables={database.tables}
                    isPending={database.isPending}
                    isTruncated={database.isTruncated}
                    error={database.error}
                    onRefresh={() => void refetchStats()}
                  />
                ) : tab === 'inbox' ? (
                  <VirtualObjectInbox
                    identity={identity}
                    data={inbox.data}
                    dataUpdatedAt={inbox.dataUpdatedAt}
                    error={inbox.error}
                    isPending={inbox.isPending}
                  />
                ) : (
                  <>
                    {views.size > 0 && (
                      <ContentPanelToolbar>
                        <SegmentedControl
                          label="Invocations"
                          options={CALLS_OPTIONS}
                          value={calls}
                          onChange={setCalls}
                        />
                      </ContentPanelToolbar>
                    )}
                    <VirtualObjectInvocations
                      data={invocations.data}
                      dataUpdatedAt={invocations.dataUpdatedAt}
                      error={invocations.error}
                      isPending={invocations.isPending}
                      readOnlyHandlers={calls === 'all' ? views : undefined}
                    />
                  </>
                )}
              </ContentPanelSection>
            </ContentPanelBody>
          </ContentPanel>
        )}
      </div>
    </SnapshotTimeProvider>
  );
}

export const sessionObjectKey = { Component };
