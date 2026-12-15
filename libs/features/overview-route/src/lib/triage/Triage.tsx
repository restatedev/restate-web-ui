import { useRef, useState } from 'react';
import {
  Button as AriaButton,
  Input,
  SearchField,
} from 'react-aria-components';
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
import { RelativeDate } from '@restate/ui-tooltip';
import { tv } from '@restate/util-styles';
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
  base: 'group flex w-full min-w-0 items-center gap-3 border-l-2 px-4 py-3.5 text-left outline-offset-[-3px] outline-focus focus-visible:outline-2',
  variants: {
    active: {
      true: 'border-l-accent bg-accent-subtle',
      false: 'border-l-transparent hover:bg-subtle',
    },
  },
});
const issueIcon = tv({
  base: 'flex size-8 shrink-0 items-center justify-center rounded-lg',
  variants: {
    strong: {
      true: 'bg-danger-subtle text-danger-strong',
      false: 'bg-warning-subtle text-warning-strong',
    },
  },
});
const metric = tv({
  base: 'text-xl font-semibold tracking-tight tabular-nums sm:text-2xl',
  variants: { alert: { true: 'text-warning-strong', false: 'text-primary' } },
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

function Signal({
  issue,
  active,
  onSelect,
  partial,
}: {
  issue: Issue;
  active: boolean;
  onSelect: () => void;
  partial: boolean;
}) {
  const strong =
    issue.kind === 'missing' ||
    (issue.kind === 'queue' && Boolean(issue.queue.blockedOn));
  const icon =
    issue.kind === 'queue'
      ? IconName.ClockAlert
      : issue.kind === 'missing'
        ? IconName.Http
        : issue.kind === 'paused'
          ? IconName.CirclePause
          : IconName.Retry;
  const label =
    issue.kind === 'queue'
      ? 'due'
      : issue.kind === 'missing'
        ? 'pinned'
        : issue.kind === 'paused'
          ? 'paused'
          : 'backing off';
  const oldest = issue.kind === 'queue' ? issue.queue.due[0]?.dueAt : undefined;
  return (
    <AriaButton
      className={issueRow({ active })}
      aria-pressed={active}
      onPress={onSelect}
    >
      <span className={issueIcon({ strong })}>
        <Icon name={icon} size="md" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="truncate text-sm font-semibold text-primary">
          {titleFor(issue)}
        </span>
        <span className="text-xs leading-4 text-tertiary">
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
          ) : issue.kind === 'paused' ? (
            'Waiting for intervention'
          ) : (
            'Retry scheduled'
          )}
        </span>
      </span>
      <Badge size="sm" intent={strong ? 'danger' : 'warning'}>
        {number(issue.count)}
        {partial ? '+' : ''} {label}
      </Badge>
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
  const retainedFailures = stats.reduce(
    (n, row) => (row.status === 'failed' ? n + Number(row.num_entries) : n),
    0,
  );
  const metrics = [
    { label: 'Unfinished', value: totals.open },
    { label: 'Paused', value: totals.paused, alert: true },
    { label: 'Backing off', value: totals.retrying, alert: true },
    {
      label: 'Due in inbox',
      value: due ?? (ready && !totals.inbox && !partial ? 0 : undefined),
      extra: snapshot?.partial,
    },
    { label: 'Scheduled', value: totals.scheduled },
    { label: 'Failed · retained', value: retainedFailures },
  ];
  const failures = recent.data?.results?.filter(
    (r) => r.status === 'failed',
  ).length;
  const check = tab === 'recent' ? recent : inbox;
  return (
    <main className="@container mx-auto w-full max-w-[86rem] px-4 pt-5 pb-24 text-primary md:px-8 lg:pt-6">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold tracking-tight">Overview</h1>
          <div className="flex items-center gap-1.5 text-xs text-muted">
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
        <div className="flex items-center gap-2">
          <Link variant="secondary-button" size="sm" href="?view=services">
            Services
          </Link>
          <Link variant="secondary-button" size="sm" href="?view=deployments">
            Deployments
          </Link>
          <Button
            variant="secondary"
            size="sm"
            disabled={
              pending || (small && (recent.isFetching || inbox.isFetching))
            }
            onClick={refresh}
          >
            <span className="flex items-center gap-1.5">
              <Icon name={IconName.Retry} size="sm" />
              Refresh
            </span>
          </Button>
        </div>
      </div>
      <div className="grid grid-cols-2 divide-x divide-default overflow-hidden rounded-xl border border-default bg-surface shadow-xs @min-[30rem]:grid-cols-3 @min-[46rem]:grid-cols-6">
        {metrics.map((m) => (
          <div key={m.label} className="space-y-1 px-4 py-4 @min-[58rem]:px-6">
            <div className="text-xs font-medium text-tertiary">{m.label}</div>
            <div className={metric({ alert: !!m.alert && !!m.value })}>
              {ready && m.value !== undefined
                ? number(m.value) + (m.extra || partial ? '+' : '')
                : '—'}
            </div>
          </div>
        ))}
      </div>
      <div
        ref={tabsRef}
        className="my-5 flex scroll-mt-12 flex-wrap items-center justify-between gap-2"
      >
        <SegmentedControl
          size="md"
          label="Investigation"
          value={tab}
          onChange={setTab}
          options={[
            {
              value: 'now',
              label: 'Needs attention',
              count: issues.length || undefined,
            },
            {
              value: 'recent',
              label: 'Recent results',
              count: failures ? (
                <span className="hidden @min-[26rem]:inline-flex">
                  <Badge intent="danger" size="xs">
                    {failures}
                    {recent.data?.partial ? '+' : ''} failed
                  </Badge>
                </span>
              ) : undefined,
            },
            { value: 'watch', label: 'Watch', count: watch?.entries.length },
          ]}
        />
        {tab !== 'watch' && (
          <SearchField
            aria-label="Filter groups"
            value={filter}
            onChange={(value) => {
              setFilter(value);
              setSelection(undefined);
              setLimit(12);
            }}
            className="flex h-8 items-center gap-2 rounded-lg border border-inset bg-inset px-2 text-sm has-[input[data-focused=true]]:ring-1 has-[input[data-focused=true]]:ring-focus"
          >
            <Icon name={IconName.Search} size="sm" tone="muted" />
            <Input
              placeholder="Service or handler…"
              className="w-44 border-0 bg-transparent p-0 text-sm outline-none placeholder:text-muted focus:ring-0"
            />
          </SearchField>
        )}
      </div>
      <div className="space-y-3">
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
                Registry unavailable. Missing deployments have not been checked.
              </p>
            )}
            {(partial || deployments.data?.partial) && (
              <p>Stats truncated at 20,000 rows. Totals may be incomplete.</p>
            )}
          </div>
        )}
        {tab !== 'watch' && ready && !small && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-default bg-surface px-4 py-3">
            <div className="flex-1 space-y-0.5">
              <p className="text-sm font-medium">
                Detailed checks are on demand
              </p>
              <p className="text-xs leading-5 text-tertiary">
                Detailed checks may be slow.{' '}
                {tab === 'recent'
                  ? 'Read up to 2,000 recent completions once.'
                  : 'Inspect up to 500 inbox entries once. Lock checks are skipped.'}
              </p>
            </div>
            <Button
              variant="secondary"
              size="sm"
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
            {tab === 'recent' ? 'Recent results' : 'Inbox check'} unavailable.{' '}
            {check.data && 'Showing the previous snapshot.'}
          </p>
        )}
        {tab === 'now' && (
          <>
            <div className="grid items-start gap-4 @min-[54rem]:grid-cols-[minmax(0,0.94fr)_minmax(0,1.06fr)]">
              <section className="min-w-0 overflow-hidden rounded-xl border border-default bg-surface shadow-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-default bg-subtle px-4 py-3">
                  <h2 className="text-sm font-semibold">
                    Investigate{' '}
                    <span className="text-muted">
                      · {filtered.length} groups
                    </span>
                  </h2>
                  <span className="text-xs text-muted">
                    {inbox.isFetching
                      ? 'Checking inbox…'
                      : snapshot?.end
                        ? 'Inbox at ' + clock(snapshot.end)
                        : inboxEmpty
                          ? 'Inbox empty'
                          : 'Inbox not checked'}
                  </span>
                </div>
                {(snapshot?.partial || snapshot?.blockersUnavailable) && (
                  <p className="border-b border-default bg-warning-subtle px-4 py-2 text-xs text-warning-strong">
                    {snapshot.partial ? 'Partial inbox sample. ' : ''}Queue
                    blockers not fully checked.
                  </p>
                )}
                <div className="divide-y divide-default">
                  {filtered.slice(0, limit).map((issue) => (
                    <Signal
                      key={issue.id}
                      issue={issue}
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
              </section>
              <div
                ref={detailsRef}
                className="min-w-0 scroll-mt-12 wrap-anywhere"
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
                      tabsRef.current?.scrollIntoView?.({ block: 'nearest' });
                    }}
                    deployments={{
                      stats,
                      pins,
                      registered,
                      revisions: details?.deployments,
                      latest: catalog.isCatalogError
                        ? undefined
                        : catalog.data.get(selected.service)?.deployment_id,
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
            <p className="text-xs leading-5 text-muted">
              Groups can overlap. Stats normally refresh every 30 seconds. Inbox
              and recent results are snapshots.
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
            <div className="space-y-3 rounded-xl border border-default bg-surface p-6">
              <h2 className="text-lg font-semibold">
                Did those invocations recover?
              </h2>
              <p className="text-sm text-secondary">
                Choose a group and watch up to 50 invocations. New calls stay
                out of the selection.
              </p>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => setTab('now')}
              >
                Choose a group
              </Button>
            </div>
          ))}
      </div>
    </main>
  );
}
