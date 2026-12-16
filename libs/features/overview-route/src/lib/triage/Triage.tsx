import { useRef, useState } from 'react';
import { Button as AriaButton } from 'react-aria-components';
import type { ServiceType } from '@restate/data-access-admin-api-spec';
import { ServiceTargetContent } from '@restate/features-service-target';
import {
  STATUS_STYLE,
  getStatusFillStyle,
} from '@restate/features-status-chart';
import { formatPercentageWithoutFraction } from '@restate/util-intl';
import { InvocationStatusBadge } from '@restate/features-invocation-ui';
import { Card, CardHeader } from '@restate/ui-card';
import {
  ContentPanelHeader,
  ContentPanelBody,
  ContentPanelSection,
} from '@restate/ui-content-panel';
import {
  useListDeployments,
  useServiceCatalog,
} from '@restate/data-access-admin-api-hooks';
import {
  useAdminBaseUrl,
  useQueryHandlerFeatures,
} from '@restate/data-access-admin-api';
import { readsInvocationEntryIndexes } from '@restate/data-access-query';
import { Badge } from '@restate/ui-badge';
import { Button } from '@restate/ui-button';
import { Icon, IconName } from '@restate/ui-icons';
import { Link } from '@restate/ui-link';
import { SegmentedControl } from '@restate/ui-tabs';
import { HoverTooltip, RelativeDate } from '@restate/ui-tooltip';
import { tv } from '@restate/util-styles';
import { OverviewPanel } from '../OverviewPanel';
import { TriageHero } from './TriageHero';
import { IssueDetails } from './IssueDetails';
import { RecentResults, WatchResults } from './Outcomes';
import {
  canInspect,
  clock,
  getIssues,
  groupPins,
  number,
  summarize,
  titleFor,
  type Issue,
  type Watch,
} from './triageModel';
import { useTriageQuery } from './useTriageQuery';

const issueRow = tv({
  base: 'group flex w-full min-w-0 items-center gap-2 border-l-2 px-3 py-2.5 text-left outline-offset-[-3px] outline-focus focus-visible:outline-2',
  variants: {
    active: {
      true: 'border-l-accent bg-accent-subtle',
      false: 'border-l-transparent hover:bg-subtle',
    },
  },
});
export function InvestigateLink() {
  const features = useQueryHandlerFeatures();
  return readsInvocationEntryIndexes({ features }) ? (
    <Link href="?view=triage" variant="secondary-button" size="sm">
      Investigate
    </Link>
  ) : null;
}

export function Triage() {
  const features = useQueryHandlerFeatures();
  const base = useAdminBaseUrl();
  if (!readsInvocationEntryIndexes({ features }))
    return (
      <div className="space-y-3 p-10 text-sm text-secondary">
        <p>
          Diagnostics require Query Engine V2 with indexes and stats tables.
        </p>
        <Link href="?view=services">Back to services</Link>
      </div>
    );
  return <Investigation key={base} />;
}

function StatusShare({
  status,
  count,
  total,
}: {
  status: 'paused' | 'backing-off';
  count: number;
  total: number;
}) {
  const ratio = count / total;
  const label =
    status === 'paused' ? 'of all paused calls' : 'of calls backing off';
  const style = STATUS_STYLE[status];
  return (
    <HoverTooltip
      content={
        number(count) +
        ' of ' +
        number(total) +
        (status === 'paused' ? ' paused calls' : ' calls backing off')
      }
    >
      <span className="flex items-center gap-2 text-2xs tabular-nums">
        {style && (
          <span
            aria-hidden
            className="hidden h-1.5 w-16 shrink-0 rounded-full bg-tint @min-[25rem]/groups:inline-flex"
          >
            <span
              className="min-w-px rounded-full border motion-safe:transition-[width]"
              style={{
                ...getStatusFillStyle(style),
                borderColor: style.stroke,
                width: ratio * 100 + '%',
              }}
            />
          </span>
        )}
        {formatPercentageWithoutFraction(ratio) + ' ' + label}
      </span>
    </HoverTooltip>
  );
}

function Signal({
  issue,
  totals,
  serviceType,
  active,
  onSelect,
  partial,
}: {
  issue: Issue;
  totals: ReturnType<typeof summarize>;
  serviceType?: ServiceType;
  active: boolean;
  onSelect: () => void;
  partial: boolean;
}) {
  const strong =
    issue.kind === 'missing' ||
    (issue.kind === 'queue' && Boolean(issue.queue.blockedOn));
  const label =
    issue.kind === 'queue'
      ? 'due'
      : issue.kind === 'missing'
        ? 'pinned'
        : issue.kind === 'paused'
          ? 'paused'
          : 'backing off';
  const count = number(issue.count) + (partial ? '+' : '');
  const oldest = issue.kind === 'queue' ? issue.queue.due[0]?.dueAt : undefined;
  return (
    <AriaButton
      className={issueRow({ active })}
      aria-label={titleFor(issue) + ' · ' + count + ' ' + label}
      aria-pressed={active}
      onPress={onSelect}
    >
      <span className="flex min-w-0 flex-1 flex-col items-start gap-1">
        <ServiceTargetContent
          service={issue.service}
          serviceType={serviceType}
          handler={'handler' in issue ? issue.handler : undefined}
          serviceKey={issue.kind === 'queue' ? issue.queue.key : undefined}
          scope={issue.kind === 'queue' ? issue.queue.scope : undefined}
          links={false}
          density="compact"
        />
        <span className="ml-0.5 text-xs leading-4 text-muted">
          {issue.kind === 'queue' ? (
            <>
              {issue.queue.blockedOn === 'lock'
                ? issue.queue.holder?.status === 'paused'
                  ? 'Paused lock holder'
                  : 'Waiting for lock'
                : issue.queue.blockedOn
                  ? 'Blocked on ' + issue.queue.blockedOn
                  : 'Due in inbox'}
              {oldest && (
                <>
                  {' '}
                  · <RelativeDate date={oldest} title="Oldest due" live />
                </>
              )}
            </>
          ) : issue.kind === 'missing' ? (
            'Deployment not registered'
          ) : !partial ? (
            <StatusShare
              status={issue.kind}
              count={issue.count}
              total={issue.kind === 'paused' ? totals.paused : totals.retrying}
            />
          ) : issue.kind === 'paused' ? (
            'Waiting for intervention'
          ) : (
            'Retry scheduled'
          )}
        </span>
      </span>
      {'handler' in issue ? (
        <span className="flex shrink-0 items-center gap-2">
          <span className="text-sm font-medium text-secondary tabular-nums">
            {count}
          </span>
          <InvocationStatusBadge status={issue.kind} density="fit" />
        </span>
      ) : (
        <Badge size="sm" intent={strong ? 'danger' : 'warning'}>
          {count} {label}
        </Badge>
      )}
      <Icon name={IconName.ChevronRight} size="sm" tone="muted" />
    </AriaButton>
  );
}

function Investigation() {
  const [tab, setTab] = useState<'now' | 'recent' | 'watch'>('now');
  const detailsRef = useRef<HTMLDivElement>(null);
  const tabsRef = useRef<HTMLDivElement>(null);
  const [selection, setSelection] = useState<string>();
  const [filter, setFilter] = useState('');
  const [watch, setWatch] = useState<Watch>();
  const [limit, setLimit] = useState(12);
  const services = useTriageQuery({ check: 'services' });
  const deployments = useTriageQuery({ check: 'deployments' });
  const catalog = useServiceCatalog(30000);
  const registry = useListDeployments({
    staleTime: 15000,
    retry: false,
    refetchInterval: (query) =>
      query.state.status === 'error' ? false : 30000,
  });
  const stats = services.data?.stats ?? [];
  const totals = summarize(stats);
  const small = canInspect(
    services.data,
    services.isSuccess &&
      services.isFetchedAfterMount &&
      !services.data?.slow &&
      !services.isStale,
  );
  const inbox = useTriageQuery(
    { check: 'inbox', blockers: small },
    small && totals.inbox > 0,
  );
  const recent = useTriageQuery(
    { check: 'recent' },
    small && totals.retained > totals.open,
  );
  const ready = !!services.data?.stats;
  const partial = !!services.data?.partial;
  const pins = groupPins(deployments.data?.stats ?? []);
  const registered = registry.isSuccess
    ? registry.data?.deployments
    : undefined;
  const inboxEmpty = services.isSuccess && !partial && totals.inbox === 0;
  const snapshot = inboxEmpty ? undefined : inbox.data;
  const issues = getIssues(stats, pins, registered, snapshot?.queues ?? []);
  const search = filter.trim().toLowerCase();
  const filtered = issues.filter((issue) =>
    (
      titleFor(issue) +
      ' ' +
      issue.kind.replace('-', ' ') +
      ' ' +
      (issue.kind === 'missing'
        ? issue.pin.id
        : issue.kind === 'queue'
          ? (issue.queue.scope ?? '')
          : '')
    )
      .toLowerCase()
      .includes(search),
  );
  const selected = selection
    ? filtered.find((issue) => issue.id === selection)
    : filtered[0];
  const due = snapshot?.queues?.reduce((sum, q) => sum + q.due.length, 0);
  const details = selected
    ? registry.data?.services.get(selected.service)
    : undefined;
  const pending =
    services.isFetching || deployments.isFetching || registry.isFetching;
  const refresh = async () => {
    deployments.refetch();
    registry.refetch();
    catalog.refetch();
    const update = await services.refetch();
    if (
      !small ||
      update.data?.slow ||
      !canInspect(update.data, update.isSuccess)
    )
      return;
    const fresh = summarize(update.data?.stats ?? []);
    if (fresh.inbox > 0 && totals.inbox > 0) inbox.refetch();
    if (fresh.retained > fresh.open && totals.retained > totals.open)
      recent.refetch();
  };
  const isPartial = (issue: Issue) =>
    issue.kind === 'queue'
      ? !!snapshot?.partial
      : issue.kind === 'missing'
        ? !!deployments.data?.partial
        : partial;
  const refreshing =
    pending || (small && (recent.isFetching || inbox.isFetching));
  const failures = recent.data?.results?.filter(
    (r) => r.status === 'failed',
  ).length;
  const check = tab === 'recent' ? recent : inbox;
  return (
    <main className="@container/hero relative mx-auto flex min-h-0 w-full flex-1 flex-col items-center text-primary">
      <h1 className="sr-only">Overview</h1>
      <TriageHero
        stats={stats}
        open={totals.open}
        partial={partial}
        isError={!ready && services.isError}
        isLoading={services.isPending}
        onRefresh={() => {
          if (!refreshing) void refresh();
        }}
      />
      <OverviewPanel
        mode="triage"
        servicesCount={catalog.data.size}
        deploymentsCount={registered?.size ?? 0}
        isServicesPending={catalog.isPending}
        isDeploymentsFetching={registry.isPending}
        isOverviewRefreshing={refreshing}
        triggerManualRefresh={refresh}
        filter={filter}
        setFilter={(value) => {
          setFilter(value);
          setSelection(undefined);
          setLimit(12);
        }}
        hideSearch={tab === 'watch'}
      >
        <ContentPanelHeader>
          <div
            ref={tabsRef}
            className="flex w-full flex-wrap items-center justify-between gap-1 p-1.5"
          >
            <SegmentedControl
              size="sm"
              label="Investigation"
              value={tab}
              onChange={setTab}
              options={[
                {
                  value: 'now',
                  label: 'Needs attention',
                  count: issues.length ? (
                    <span className="ml-1.5 hidden align-middle @min-[25rem]/hero:inline-flex">
                      <Badge size="xs">{issues.length}</Badge>
                    </span>
                  ) : undefined,
                },
                {
                  value: 'recent',
                  label: 'Recent results',
                  count: failures ? (
                    <span className="ml-1.5 hidden align-middle @min-[30rem]/hero:inline-flex">
                      <Badge intent="danger" size="xs">
                        {failures}
                        {recent.data?.partial ? '+' : ''} failed
                      </Badge>
                    </span>
                  ) : undefined,
                },
                {
                  value: 'watch',
                  label: 'Watch',
                  count: watch && (
                    <span className="ml-1.5 hidden align-middle @min-[25rem]/hero:inline-flex">
                      <Badge size="xs">{watch.entries.length}</Badge>
                    </span>
                  ),
                },
              ]}
            />
            <div className="hidden items-center gap-1.5 px-2 text-xs text-muted tabular-nums @min-[42rem]/hero:flex">
              <Icon name={IconName.Timer} size="sm" tone="subtle" />
              {ready && (
                <>
                  {number(totals.retained)}
                  {partial ? '+' : ''} retained ·{' '}
                  {services.isError ? 'Last read' : 'Stats at'}{' '}
                  {clock(services.dataUpdatedAt)}
                </>
              )}
            </div>
          </div>
        </ContentPanelHeader>
        <ContentPanelBody bottomSpace>
          <ContentPanelSection>
            <div className="@container space-y-3 px-2 pt-2.5 @min-[40rem]/hero:px-3">
              {(services.data?.slow || deployments.data?.slow) && (
                <p role="status" className="text-sm text-warning-strong">
                  Slow stats read. Automatic refresh paused for{' '}
                  {services.data?.slow && deployments.data?.slow
                    ? 'service and deployment'
                    : services.data?.slow
                      ? 'service'
                      : 'deployment'}{' '}
                  counts. Use Refresh to try again.
                </p>
              )}
              {(services.isError ||
                deployments.isError ||
                registry.isError ||
                partial ||
                deployments.data?.partial) && (
                <div
                  role="alert"
                  className="space-y-1 rounded-xl border border-warning bg-warning-subtle px-4 py-3 text-sm text-warning-strong"
                >
                  {services.isError && (
                    <p>
                      Service counts unavailable.{' '}
                      {ready && 'Showing the previous snapshot.'}
                    </p>
                  )}
                  {deployments.isError && (
                    <p>
                      Could not refresh pinned counts. Deployment coverage is
                      incomplete.
                    </p>
                  )}
                  {registry.isError && (
                    <p>
                      Registry unavailable. Missing deployments have not been
                      checked.
                    </p>
                  )}
                  {(partial || deployments.data?.partial) && (
                    <p>
                      Stats truncated at 20,000 rows. Totals may be incomplete.
                    </p>
                  )}
                </div>
              )}
              {tab !== 'watch' && ready && !small && (
                <div className="flex flex-wrap items-center gap-2 px-1 pt-0.5">
                  <Icon name={IconName.Timer} size="sm" tone="muted" />
                  <p className="flex-1 text-xs leading-5 text-tertiary">
                    <span className="font-medium">
                      Detailed checks are on demand
                    </span>
                    <span className="mx-1.5 text-subtle">·</span>
                    {tab === 'recent'
                      ? 'Reading up to 2,000 recent completions may be slow.'
                      : 'Reading up to 500 inbox entries may be slow. Lock checks are skipped.'}
                  </p>
                  <Button
                    variant="secondary"
                    size="xs"
                    disabled={check.isFetching}
                    onClick={() => check.refetch()}
                  >
                    {check.isFetching
                      ? 'Checking…'
                      : tab === 'recent'
                        ? 'Check recent results'
                        : 'Check inbox'}
                  </Button>
                </div>
              )}
              {tab !== 'watch' && check.isError && (
                <p role="alert" className="text-sm text-danger-strong">
                  {tab === 'recent' ? 'Recent results' : 'Inbox check'}{' '}
                  unavailable. {check.data && 'Showing the previous snapshot.'}
                </p>
              )}
              {tab === 'now' && (
                <>
                  <div className="grid items-start gap-3 @min-[49rem]:grid-cols-[minmax(0,0.84fr)_minmax(0,1.16fr)]">
                    <Card>
                      <CardHeader
                        icon={IconName.ListFilter}
                        title="Issue groups"
                        titleAddon={<Badge size="xs">{filtered.length}</Badge>}
                        action={
                          <span className="text-xs text-muted tabular-nums">
                            {inbox.isFetching
                              ? 'Checking inbox…'
                              : snapshot?.end
                                ? (due
                                    ? number(due) +
                                      (snapshot.partial ? '+' : '') +
                                      ' due · '
                                    : '') +
                                  'Inbox at ' +
                                  clock(snapshot.end)
                                : inboxEmpty
                                  ? 'Inbox empty'
                                  : 'Inbox not checked'}
                          </span>
                        }
                      />
                      {(snapshot?.partial || snapshot?.blockersUnavailable) && (
                        <p className="border-b border-default bg-warning-subtle px-4 py-2 text-xs text-warning-strong">
                          {snapshot.partial ? 'Partial inbox sample. ' : ''}
                          Queue blockers not fully checked.
                        </p>
                      )}
                      <div className="@container/groups divide-y divide-default">
                        {filtered.slice(0, limit).map((issue) => (
                          <Signal
                            key={issue.id}
                            issue={issue}
                            totals={totals}
                            serviceType={catalog.data.get(issue.service)?.ty}
                            active={issue.id === selected?.id}
                            partial={isPartial(issue)}
                            onSelect={() => {
                              setSelection(issue.id);
                              const panel = detailsRef.current;
                              if (
                                panel &&
                                (panel.getBoundingClientRect().top >
                                  window.innerHeight / 2 ||
                                  panel.getBoundingClientRect().top < 0)
                              )
                                panel.scrollIntoView({ block: 'start' });
                            }}
                          />
                        ))}
                      </div>
                      {!filtered.length && (
                        <p className="p-5 text-sm text-secondary">
                          {!ready
                            ? services.isError
                              ? 'No service data.'
                              : 'Loading service counts…'
                            : search
                              ? 'No matching groups.'
                              : 'No groups found in the available checks.'}
                        </p>
                      )}
                      {filtered.length > limit && (
                        <div className="p-3">
                          <Button
                            size="xs"
                            variant="secondary"
                            onClick={() => setLimit(limit + 12)}
                          >
                            Show more groups ({filtered.length - limit})
                          </Button>
                        </div>
                      )}
                    </Card>
                    <div
                      ref={detailsRef}
                      className="min-w-0 scroll-mt-[calc(var(--cp-content-top)+1rem)] wrap-anywhere @min-[49rem]:sticky @min-[49rem]:top-[calc(var(--cp-content-top)+0.75rem)]"
                    >
                      {selected ? (
                        <IssueDetails
                          key={selected.id}
                          issue={selected}
                          partial={isPartial(selected)}
                          automatic={small && selection === selected.id}
                          selectedAt={inbox.dataUpdatedAt}
                          watch={(value) => {
                            setWatch(value);
                            setTab('watch');
                            tabsRef.current?.scrollIntoView?.({
                              block: 'nearest',
                            });
                          }}
                          deployments={{
                            stats,
                            pins,
                            registered,
                            revisions: details?.deployments,
                            latest: catalog.isCatalogError
                              ? undefined
                              : catalog.data.get(selected.service)
                                  ?.deployment_id,
                            partial:
                              partial ||
                              !services.isSuccess ||
                              !deployments.isSuccess ||
                              !!deployments.data?.partial,
                          }}
                        />
                      ) : (
                        <div className="rounded-xl border border-default bg-surface p-6 text-sm text-secondary">
                          {selection
                            ? 'This group is no longer listed. Check watched invocations to confirm their outcomes.'
                            : 'Select a group to review evidence and follow individual invocations.'}
                        </div>
                      )}
                    </div>
                  </div>
                  <p className="px-1 text-xs leading-5 text-muted">
                    Groups can overlap. Stats normally refresh every 30 seconds.
                    Inbox and recent results are snapshots.
                  </p>
                </>
              )}
              {tab === 'recent' &&
                (recent.data ? (
                  <RecentResults data={recent.data} search={search} />
                ) : (
                  <p className="p-4 text-sm text-tertiary">
                    {recent.isFetching
                      ? 'Checking retained completions…'
                      : small && !recent.isError
                        ? 'No retained completions.'
                        : 'Recent results have not been checked.'}
                  </p>
                ))}
              {tab === 'watch' &&
                (watch ? (
                  <WatchResults
                    watch={watch}
                    stop={() => {
                      setWatch(undefined);
                      setTab('now');
                    }}
                  />
                ) : (
                  <Card>
                    <CardHeader
                      icon={IconName.Eye}
                      title="Did those invocations recover?"
                    />
                    <div className="space-y-3 p-3">
                      <p className="text-sm text-secondary">
                        Choose a group and watch up to 50 invocations. New calls
                        stay out of the selection.
                      </p>
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => setTab('now')}
                      >
                        Choose a group
                      </Button>
                    </div>
                  </Card>
                ))}
            </div>
          </ContentPanelSection>
        </ContentPanelBody>
      </OverviewPanel>
    </main>
  );
}
