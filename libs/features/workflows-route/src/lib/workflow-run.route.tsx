import {
  useGetWorkflowRun,
  useGetWorkflowRunStats,
  useServiceDetails,
} from '@restate/data-access-admin-api-hooks';
import { useRestateContext } from '@restate/features-restate-context';
import { ServiceTarget } from '@restate/features-service-target';
import { StateStatsCard } from '@restate/features-state-object-route';
import {
  formatWorkflowRunIdentity,
  type WorkflowRunIdentity,
} from '@restate/features-workflow-run';
import { Actions, InvocationTabIcon } from '@restate/features-invocation-route';
import { InvocationStatusHeader } from '@restate/features-invocation-ui';
import { Breadcrumbs } from '@restate/ui-breadcrumbs';
import { CardGrid } from '@restate/ui-card';
import { EmptyState } from '@restate/ui-empty-state';
import { ErrorBanner, QueryErrorNotice } from '@restate/ui-error';
import { IconName } from '@restate/ui-icons';
import { PageTitle } from '@restate/ui-layout';
import { getObjectScope } from '@restate/util-scope';
import { SnapshotTimeProvider } from '@restate/util-snapshot-time';
import { useMemo } from 'react';
import { useParams, useSearchParams } from 'react-router';
import { WorkflowDetails, workflowRunTabFromSearch } from './WorkflowDetails';
import {
  WorkflowRunCard,
  WorkflowRunUnavailableBanner,
} from './WorkflowRunCard';
import { WorkflowInteractionsCard } from './WorkflowInteractionsCard';

function Component() {
  const { service = '', workflowId = '' } = useParams<{
    service: string;
    workflowId: string;
  }>();
  const [searchParams] = useSearchParams();
  const { baseUrl, scope: pickedScope } = useRestateContext();
  const scope = getObjectScope(baseUrl, searchParams);
  const tab = workflowRunTabFromSearch(searchParams);
  const identity = useMemo<WorkflowRunIdentity>(
    () => ({
      service,
      id: workflowId,
      ...(scope !== undefined ? { scope } : {}),
    }),
    [scope, service, workflowId],
  );
  const {
    data: serviceMetadata,
    error: serviceError,
    isPending: isServicePending,
  } = useServiceDetails(service, {
    enabled: Boolean(service),
  });
  const {
    data,
    dataUpdatedAt,
    error: runError,
    isPending: isRunPending,
    isFetching: isRunFetching,
    refetch: refetchRun,
  } = useGetWorkflowRun(service, workflowId, scope, {
    enabled: Boolean(service) && Boolean(workflowId),
    refetchOnWindowFocus: true,
  });
  const runInvocation = data?.runInvocation;
  const stats = useGetWorkflowRunStats(
    service,
    workflowId,
    scope,
    runInvocation?.id,
    {
      enabled:
        Boolean(service) && Boolean(workflowId) && Boolean(runInvocation?.id),
      refetchOnWindowFocus: true,
    },
  );
  const { data: statsData, dataUpdatedAt: statsDataUpdatedAt } = stats;
  const isWorkflow = serviceMetadata?.ty === 'Workflow';
  const isUnavailable = !isServicePending && (!serviceMetadata || !isWorkflow);
  const error = serviceError ?? runError;

  return (
    <SnapshotTimeProvider
      lastSnapshot={Math.max(dataUpdatedAt, statsDataUpdatedAt)}
    >
      <div className="flex min-h-0 flex-1 flex-col [--cp-toolbar-top:var(--header-height,6.75rem)] [--cp-toolbar-tuck:var(--cp-toolbar-top)] [&_:focus]:scroll-mt-[var(--cp-toolbar-top)]">
        <PageTitle
          name={`${service}/${workflowId}`}
          scope={scope}
          kind="Workflow run"
        />
        <InvocationTabIcon
          invocation={runInvocation}
          dataUpdatedAt={dataUpdatedAt}
        />
        <h1 className="sr-only">
          Workflow {formatWorkflowRunIdentity(identity)}
        </h1>
        <InvocationStatusHeader
          actions={
            runInvocation && (
              <Actions
                invocation={runInvocation}
                mini={false}
                className="rounded-l-lg text-sm"
                splitClassName="rounded-r-lg"
              />
            )
          }
          invocation={runInvocation}
          className="min-w-0"
          trail={<Breadcrumbs />}
        >
          <ServiceTarget
            scope={scope}
            showScope={scope !== pickedScope}
            service={service}
            serviceKey={workflowId}
            serviceType="Workflow"
            links="service"
            showHandler={false}
            variant="header"
            className="min-w-0 flex-[0_1_auto]"
          />
        </InvocationStatusHeader>
        {data && !runInvocation && <WorkflowRunUnavailableBanner />}
        {runInvocation && (
          <QueryErrorNotice
            label="Workflow statistics"
            query={stats}
            className="mx-5 mt-2 max-md:mx-4"
          />
        )}
        {(runInvocation || statsData) && (
          <CardGrid
            distribution={runInvocation && statsData?.state ? '5-4-2' : 'equal'}
            className="relative z-40 mx-5 mt-2 max-md:mx-4"
          >
            {runInvocation && (
              <WorkflowRunCard invocation={runInvocation} stats={statsData} />
            )}
            {statsData && (
              <>
                <WorkflowInteractionsCard stats={statsData} />
                {statsData.state && (
                  <StateStatsCard
                    numKeys={statsData.state.numKeys}
                    totalSize={statsData.state.totalSize}
                    description="Stored by this Workflow"
                  />
                )}
              </>
            )}
          </CardGrid>
        )}
        {serviceError ? (
          <div className="px-5 py-20">
            <EmptyState
              icon={IconName.TriangleAlert}
              intent="danger"
              title="Couldn’t load this Workflow"
            >
              <ErrorBanner error={serviceError} className="w-full" />
            </EmptyState>
          </div>
        ) : isUnavailable ? (
          <div className="px-5 py-20">
            <EmptyState
              icon={IconName.Workflow}
              title="Workflow service not found"
              description="The service may have been removed or may no longer be a Workflow."
            />
          </div>
        ) : runError && !data ? (
          <div className="px-5 py-20">
            <EmptyState
              icon={IconName.TriangleAlert}
              intent="danger"
              title="Couldn’t load this Workflow run"
            >
              <ErrorBanner error={runError} className="w-full" />
            </EmptyState>
          </div>
        ) : (
          <WorkflowDetails
            identity={identity}
            tab={tab}
            deploymentId={serviceMetadata?.deployment_id}
            data={data}
            error={error}
            isPending={isRunPending}
            isFetching={isRunFetching}
            onRefresh={() => void refetchRun()}
          />
        )}
      </div>
    </SnapshotTimeProvider>
  );
}

export const workflowRun = { Component };
