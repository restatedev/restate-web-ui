import { TenantServiceTarget } from './TenantServiceTarget';
import type { TenantInvocationsProps } from './TenantInvocations';
import {
  getPollInterval,
  useGetInvocationJournalWithInvocationV2,
} from '@restate/data-access-admin-api-hooks';
import { useRestateContext } from '@restate/features-restate-context';
import {
  InvocationStatusHeader,
  Status,
} from '@restate/features-invocation-ui';
import {
  ServiceTarget,
  ServiceTargetProvider,
} from '@restate/features-service-target';
import { ContentPanel, ContentPanelBody } from '@restate/ui-content-panel';
import { ErrorBanner } from '@restate/ui-error';
import { CardGrid } from '@restate/ui-card';
import { PageTitle } from '@restate/ui-layout';
import {
  InvocationLifecycleCard,
  Actions,
  InvocationActions,
  InvocationTabIcon,
  JournalV2,
} from '@restate/features-invocation-route';
import {
  Breadcrumbs,
  BreadcrumbsProvider,
} from '@restate/features-breadcrumbs';
import { Spinner } from '@restate/ui-loading';
import { SnapshotTimeProvider } from '@restate/util-snapshot-time';

export interface TenantInvocationProps extends TenantInvocationsProps {
  invocationId: string;
}

export function TenantInvocation({
  scope,
  invocationId,
}: TenantInvocationProps) {
  const { baseUrl } = useRestateContext();
  return (
    <ServiceTargetProvider component={TenantServiceTarget}>
      <BreadcrumbsProvider patternPrefix={baseUrl.replace(/\/$/, '')}>
        <TenantInvocationContent
          key={`${scope}:${invocationId}`}
          scope={scope}
          invocationId={invocationId}
        />
        <InvocationActions />
      </BreadcrumbsProvider>
    </ServiceTargetProvider>
  );
}

function TenantInvocationContent({
  scope,
  invocationId,
}: TenantInvocationProps) {
  const { data, isPending, error, dataUpdatedAt } =
    useGetInvocationJournalWithInvocationV2(
      invocationId,
      {
        enabled: Boolean(invocationId),
        retry: false,
        refetchInterval: (query) =>
          query.state.data?.completed_at
            ? false
            : getPollInterval(query.state, 1000),
      },
      false,
    );
  return (
    <SnapshotTimeProvider lastSnapshot={dataUpdatedAt}>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col [--cp-toolbar-top:var(--header-height,6.75rem)] [--cp-toolbar-tuck:var(--cp-toolbar-top)] [&_:focus]:scroll-mt-[var(--cp-toolbar-top)]">
        <PageTitle
          name={data?.target}
          scope={scope}
          kind="Invocation"
          id={invocationId}
        />
        <InvocationTabIcon invocation={data} dataUpdatedAt={dataUpdatedAt} />
        <h1 className="sr-only">Invocation {invocationId}</h1>
        <InvocationStatusHeader
          mobileSticky="trail"
          actions={
            <Actions
              invocation={data}
              mini={false}
              className="rounded-l-lg text-sm"
              splitClassName="rounded-r-lg"
            />
          }
          invocation={data}
          trail={<Breadcrumbs preserveQueryParams={['service', 'status']} />}
        >
          {data && (
            <>
              <ServiceTarget
                scope={data.scope}
                service={data.target_service_name}
                serviceKey={data.target_service_key}
                handler={data.target_handler_name}
                serviceType={data.target_service_ty}
                variant="header"
                className="min-w-0 flex-[0_1_auto]"
              />
              <div className="shrink-0">
                <Status invocation={data} mini="md" timeline={false} />
              </div>
            </>
          )}
        </InvocationStatusHeader>
        {error && (
          <div className="mx-5 mt-2 max-md:mx-4">
            <ErrorBanner error={error} />
          </div>
        )}
        {isPending && (
          <div
            role="status"
            className="flex items-center gap-2 text-sm text-muted"
          >
            <Spinner />
            Loading invocation…
          </div>
        )}
        {data && (
          <>
            <CardGrid
              columns={1}
              className="relative z-40 mx-5 mt-2 empty:hidden max-md:mx-4"
            >
              <InvocationLifecycleCard
                invocation={data}
                journalEntries={data.journal?.entries}
                linkService={false}
              />
            </CardGrid>
            <ContentPanel
              variant="details"
              tabs={{
                items: [{ id: 'journal', label: 'Journal' }],
                defaultId: 'journal',
              }}
            >
              <ContentPanelBody>
                <JournalV2
                  invocationId={invocationId}
                  showIntrospection={false}
                  withVqueueSnapshot={false}
                />
              </ContentPanelBody>
            </ContentPanel>
          </>
        )}
      </div>
    </SnapshotTimeProvider>
  );
}
