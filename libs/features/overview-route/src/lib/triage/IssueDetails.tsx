import type { ReactNode } from 'react';
import { useState } from 'react';
import { useRestateContext } from '@restate/features-restate-context';
import { ServiceTargetContent } from '@restate/features-service-target';
import {
  DEFAULT_STYLE,
  STATUS_STYLE,
  StackedStatusBar,
  InvocationsBreakdownTooltipContent,
} from '@restate/features-status-chart';
import { Card, CardHeader } from '@restate/ui-card';
import { Badge } from '@restate/ui-badge';
import { Button } from '@restate/ui-button';
import { Icon, IconName } from '@restate/ui-icons';
import { Link } from '@restate/ui-link';
import { RelativeDate } from '@restate/ui-tooltip';
import {
  toServiceAndHandlerStatusInvocationsHref,
  toInFlightPlusScheduledInvocationsHref,
} from '@restate/util-invocation-links';
import {
  clock,
  number,
  titleFor,
  summarize,
  type Entry,
  type Issue,
  type Pin,
  type Queue,
  type Stat,
  type Watch,
} from './triageModel';
import { useTriageQuery } from './useTriageQuery';

export function InvocationLink({
  id,
  children,
}: {
  id: string;
  children?: ReactNode;
}) {
  const { baseUrl } = useRestateContext();
  return (
    <Link
      variant="icon"
      className="inline-flex"
      href={`${baseUrl}/invocations/${encodeURIComponent(id)}`}
      target="_blank"
      aria-label={'Open invocation ' + id}
    >
      <Icon
        name={IconName.Invocation}
        size="sm"
        tone="subtle"
        className="mr-1"
      />
      {children ?? (
        <span title={id} className="font-mono text-xs">
          {id.slice(0, 9)}…{id.slice(-6)}
        </span>
      )}
      <Icon
        name={IconName.ArrowUpRight}
        size="xs"
        tone="subtle"
        className="ml-1"
      />
    </Link>
  );
}

function pinHref(baseUrl: string, service: string, id: string) {
  const [path, query] =
    toInFlightPlusScheduledInvocationsHref(baseUrl).split('?');
  const params = new URLSearchParams(query);
  params.set(
    'filter_target_service_name',
    JSON.stringify({ operation: 'IN', value: [service] }),
  );
  params.set(
    'filter_deployment',
    JSON.stringify({ operation: 'IN', value: [id] }),
  );
  return path + '?' + params.toString();
}

export interface DeploymentContext {
  stats: Stat[];
  pins: Pin[];
  registered?: ReadonlyMap<string, unknown>;
  revisions?: Record<number, string[]>;
  latest?: string;
  partial: boolean;
}

function PinBar({
  counts,
  title,
}: {
  counts: Pick<Pin, 'total' | 'paused' | 'retrying'>;
  title: string;
}) {
  const { total, paused, retrying } = counts;
  const statuses = [
    {
      name: 'paused',
      count: paused,
      ...(STATUS_STYLE.paused ?? DEFAULT_STYLE),
    },
    {
      name: 'backing-off',
      count: retrying,
      ...(STATUS_STYLE['backing-off'] ?? DEFAULT_STYLE),
    },
    {
      name: 'other',
      label: 'Other unfinished',
      count: total - paused - retrying,
      ...DEFAULT_STYLE,
    },
  ].filter((status) => status.count > 0);
  return (
    <StackedStatusBar
      total={total}
      statuses={statuses}
      tooltipContent={
        <InvocationsBreakdownTooltipContent
          title={title}
          total={total}
          statuses={statuses}
        />
      }
    />
  );
}

function DeploymentComparison({
  service,
  data,
}: {
  service: string;
  data: DeploymentContext;
}) {
  const { baseUrl } = useRestateContext();
  const pins = data.pins.filter((p) => p.service === service);
  const totals = summarize(
    data.stats.filter((s) => s.service_name === service),
  );
  const ids = [
    ...new Set([
      ...pins.map((p) => p.id),
      ...Object.values(data.revisions ?? {}).flat(),
    ]),
  ];
  const unattributed = pins.reduce(
    (rest, p) => ({
      total: rest.total - p.total,
      paused: rest.paused - p.paused,
      retrying: rest.retrying - p.retrying,
    }),
    { total: totals.open, paused: totals.paused, retrying: totals.retrying },
  );
  const [limit, setLimit] = useState(5);
  const showUnpinned =
    !data.partial &&
    Object.values(unattributed).every((n) => n >= 0) &&
    unattributed.paused + unattributed.retrying <= unattributed.total;
  const rows = ids.slice(0, limit).map((id) => {
    const pin = pins.find((p) => p.id === id);
    const state = !data.registered
      ? 'Unknown'
      : !data.registered.has(id)
        ? 'Missing'
        : id === data.latest
          ? 'Latest'
          : 'Registered';
    const label = (
      <span title={id} className="font-mono text-2xs whitespace-nowrap">
        {id.slice(0, 6)}…{id.slice(-5)}
      </span>
    );
    return (
      <tr key={id} className="border-t border-default">
        <td className="py-1 text-left">
          <div className="flex flex-wrap items-center gap-1">
            {pin ? (
              <Link
                target="_blank"
                variant="icon"
                aria-label={'Inspect ' + id}
                href={pinHref(baseUrl, service, id)}
              >
                {label}
                <Icon
                  name={IconName.ArrowUpRight}
                  size="xs"
                  tone="subtle"
                  className="ml-0.5"
                />
              </Link>
            ) : (
              label
            )}
            <Badge
              size="xs"
              intent={state === 'Missing' ? 'danger' : 'neutral'}
            >
              {state}
            </Badge>
          </div>
        </td>
        <td className="w-1/5 px-2">
          {pin && !data.partial && <PinBar counts={pin} title={id} />}
        </td>
        {[pin?.total, pin?.paused, pin?.retrying].map((n, i) => (
          <td key={i} className="pl-2">
            {data.partial ? (n ? number(n) + '+' : '—') : number(n ?? 0)}
          </td>
        ))}
      </tr>
    );
  });
  return (
    <section className="space-y-1.5 px-3 py-2.5">
      <div className="flex items-center gap-1.5 text-xs">
        <Icon name={IconName.Http} size="sm" tone="muted" />
        <span className="shrink-0 font-semibold text-secondary">
          Deployment pins
        </span>
        <span className="truncate text-2xs text-muted">
          {service} · all handlers
        </span>
      </div>
      <div className="overflow-auto">
        <table className="w-full text-right text-2xs whitespace-nowrap text-secondary tabular-nums">
          <thead className="text-muted">
            <tr>
              <th className="pb-1 text-left font-medium">Deployment</th>
              <th>
                <span className="sr-only">Status breakdown</span>
              </th>
              <th className="pb-1 pl-2 font-medium">Open</th>
              <th className="pb-1 pl-2 font-medium">Paused</th>
              <th className="pb-1 pl-2 font-medium">Backing off</th>
            </tr>
          </thead>
          <tbody>
            {rows}
            {showUnpinned && unattributed.total > 0 && (
              <tr className="border-t border-default">
                <td className="py-1.5 pl-1 text-left">Unpinned ≈</td>
                <td className="px-2">
                  <PinBar counts={unattributed} title="Unpinned (estimate)" />
                </td>
                <td>{number(unattributed.total)}</td>
                <td>{number(unattributed.paused)}</td>
                <td>{number(unattributed.retrying)}</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {ids.length > limit && (
        <Button
          size="xs"
          variant="secondary"
          onClick={() => setLimit(limit + 10)}
        >
          Show more deployments
        </Button>
      )}
      <p className="text-2xs leading-4 text-muted">
        {!showUnpinned
          ? 'Unpinned count unavailable. The two snapshots may differ.'
          : unattributed.total > 0
            ? 'Unpinned is estimated from two snapshots. It cannot identify which deployment ran a call.'
            : 'Counts include all unfinished invocations for this service.'}
      </p>
    </section>
  );
}

type WatchHandler = (watch: Watch) => void;

function EntryList({
  entries,
  title,
  watch,
  selectedAt,
  children,
}: {
  entries: Entry[];
  title: string;
  watch: WatchHandler;
  selectedAt: number;
  children?: ReactNode;
}) {
  const [limit, setLimit] = useState(5);
  if (!entries.length)
    return (
      <p className="text-xs text-muted">No matching calls at this check.</p>
    );
  const cohort = entries.slice(0, 50);
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex items-center gap-1 text-2xs text-muted tabular-nums">
          <Icon name={IconName.Timer} size="xs" />
          Snapshot at {clock(selectedAt)}
        </span>
        <Button
          size="xs"
          onClick={() => watch({ title, entries: cohort, selectedAt })}
        >
          <span className="flex items-center gap-1">
            <Icon name={IconName.Eye} size="sm" />
            Watch {cohort.length}{' '}
            {cohort.length === 1 ? 'invocation' : 'invocations'}
          </span>
        </Button>
      </div>
      {children}
      <div className="divide-y divide-default">
        {entries.slice(0, limit).map((e) => (
          <div key={e.entry_id} className="py-0.5">
            <div className="flex flex-wrap items-center justify-between gap-1">
              <InvocationLink id={e.entry_id} />
              <span className="text-2xs text-muted">
                {e.dueAt ? 'Due' : 'Changed'}{' '}
                <RelativeDate
                  live
                  date={e.dueAt ?? e.transitioned_at}
                  title={e.dueAt ? 'Due since' : 'Entered status'}
                />
              </span>
            </div>
            {!e.dueAt && (
              <div className="pl-1 text-2xs leading-4 text-muted">
                {[
                  e.scope ?? 'Unscoped',
                  e.target_service_key,
                  e.deployment ?? 'Unpinned',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </div>
            )}
            {e.reason && (
              <p className="mt-1 mb-1.5 rounded-md bg-muted px-2 py-1 text-xs leading-4 text-secondary">
                <span className="text-muted">Recorded pause · </span>
                {e.reason}
              </p>
            )}
          </div>
        ))}
      </div>
      {entries.length > limit && (
        <Button
          size="xs"
          variant="secondary"
          onClick={() => setLimit(limit + 10)}
        >
          Show more invocations ({number(entries.length - limit)})
        </Button>
      )}
    </div>
  );
}

function QueueDetails({
  queue,
  watch,
  selectedAt,
}: {
  queue: Queue;
  watch: WatchHandler;
  selectedAt: number;
}) {
  return (
    <div className="@container space-y-2 px-3 py-2.5">
      {queue.head && queue.blockedOn && (
        <div className="flex flex-col items-center gap-1 rounded-lg border border-default bg-surface px-2 py-2 shadow-xs @sm:flex-row @sm:gap-2">
          {queue.holder && (
            <>
              <div className="flex min-w-0 flex-1 flex-col items-start">
                <div className="flex flex-wrap items-center gap-1 pl-1 text-xs font-medium text-secondary">
                  <Icon name={IconName.Security} size="xs" tone="muted" />
                  Lock holder
                  <Badge
                    size="xs"
                    intent={
                      queue.holder.status === 'paused' ||
                      queue.holder.status === 'backing-off'
                        ? 'warning'
                        : 'neutral'
                    }
                  >
                    {queue.holder.status}
                  </Badge>
                </div>
                <InvocationLink id={queue.holder.entry_id} />
                {queue.acquiredAt && (
                  <span className="pl-1 text-2xs text-muted">
                    Acquired{' '}
                    <RelativeDate
                      date={queue.acquiredAt}
                      title="Lock acquired"
                      live
                    />
                  </span>
                )}
              </div>
              <span className="rotate-90 @sm:rotate-0">
                <Icon name={IconName.ArrowRight} size="md" tone="subtle" />
              </span>
            </>
          )}
          <div className="flex min-w-0 flex-1 flex-col items-start">
            <div className="flex items-center gap-1 pl-1 text-xs font-medium text-secondary">
              <Icon name={IconName.ClockAlert} size="xs" tone="muted" />
              Queue head
            </div>
            <InvocationLink id={queue.head} />
            <span className="pl-1 text-2xs leading-4 text-muted">
              Waiting for{' '}
              {queue.blockedOn === 'lock'
                ? 'a lock'
                : queue.blockedOn.replaceAll('_', ' ')}
            </span>
          </div>
        </div>
      )}
      <EntryList
        title={[queue.service, queue.key].filter(Boolean).join(' / ')}
        entries={queue.due}
        selectedAt={selectedAt}
        watch={watch}
      >
        {queue.due.length > 50 && (
          <p className="text-xs text-muted">
            Watching selects the 50 oldest due in this sample.
          </p>
        )}
      </EntryList>
      <p className="text-2xs text-muted">
        Excludes {number(queue.future)} with a future start or retry.
      </p>
    </div>
  );
}

function Examples({
  issue,
  automatic,
  watch,
}: {
  issue: Extract<Issue, { handler: string }>;
  automatic: boolean;
  watch: WatchHandler;
}) {
  const examples = useTriageQuery(
    {
      check: 'examples',
      service: issue.service,
      handler: issue.handler,
      status: issue.kind,
    },
    automatic,
  );
  const { baseUrl } = useRestateContext();
  return (
    <div className="space-y-2 px-3 py-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link
          variant="secondary-button"
          target="_blank"
          size="xs"
          href={toServiceAndHandlerStatusInvocationsHref(
            baseUrl,
            issue.service,
            issue.handler,
            issue.kind,
          )}
        >
          <span className="flex items-center gap-1">
            Open in Invocations <Icon name={IconName.ArrowUpRight} size="xs" />
          </span>
        </Link>
        <Button
          variant="secondary"
          size="xs"
          disabled={examples.isFetching}
          onClick={() => examples.refetch()}
        >
          {examples.isFetching
            ? 'Checking…'
            : examples.data
              ? 'Check again'
              : 'Load examples'}
        </Button>
      </div>
      {!automatic && !examples.data && (
        <p className="text-xs leading-5 text-muted">
          Checking this handler can be slow. Loads up to 50 invocations once.
        </p>
      )}
      {examples.isError && (
        <p role="alert" className="text-xs text-danger-strong">
          Could not refresh examples.
        </p>
      )}
      {examples.data?.entries && (
        <EntryList
          entries={examples.data.entries}
          title={titleFor(issue)}
          watch={watch}
          selectedAt={examples.dataUpdatedAt}
        >
          {examples.data.partial && (
            <p className="text-xs text-muted">
              First 50 matches in engine order. This sample may not reflect the
              whole group.
            </p>
          )}
          {examples.data.reasonsUnavailable && (
            <p className="text-xs text-muted">Pause messages unavailable.</p>
          )}
        </EntryList>
      )}
    </div>
  );
}

const issueDetails = {
  queue: { icon: IconName.ClockAlert, title: 'Inbox queue', countLabel: 'due' },
  missing: {
    icon: IconName.Http,
    title: 'Missing deployment',
    countLabel: 'pinned',
  },
  paused: { icon: IconName.Pause, title: 'Paused', countLabel: 'paused' },
  'backing-off': {
    icon: IconName.Retry,
    title: 'Backing off',
    countLabel: 'backing off',
  },
};

export function IssueDetails({
  issue,
  automatic,
  deployments,
  watch,
  selectedAt,
  partial,
}: {
  issue: Issue;
  automatic: boolean;
  deployments: DeploymentContext;
  watch: WatchHandler;
  selectedAt: number;
  partial: boolean;
}) {
  const { baseUrl } = useRestateContext();
  const { icon, title, countLabel } = issueDetails[issue.kind];
  return (
    <Card>
      <CardHeader icon={icon} title={title} />
      <div className="flex min-w-0 items-center justify-between gap-2 px-3 py-2.5">
        <ServiceTargetContent
          service={issue.service}
          handler={'handler' in issue ? issue.handler : undefined}
          serviceKey={issue.kind === 'queue' ? issue.queue.key : undefined}
          scope={issue.kind === 'queue' ? issue.queue.scope : undefined}
          links={false}
          density="compact"
        />
        <div className="flex shrink-0 items-center gap-2">
          {issue.kind !== 'missing' && (
            <span className="text-2xs text-muted">
              {issue.kind === 'queue'
                ? issue.queue.scope
                  ? 'At last check'
                  : 'Unscoped'
                : 'All scopes'}
            </span>
          )}
          <Badge
            size="xs"
            intent={issue.kind === 'missing' ? 'danger' : 'warning'}
          >
            {partial ? 'At least ' : ''}
            {number(issue.count)} {countLabel}
          </Badge>
        </div>
      </div>
      {issue.kind === 'queue' ? (
        <QueueDetails
          queue={issue.queue}
          watch={watch}
          selectedAt={selectedAt}
        />
      ) : issue.kind === 'missing' ? (
        <div className="space-y-2 px-3 py-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <Icon name={IconName.Http} size="sm" tone="muted" />
            <span className="font-mono text-xs text-secondary">
              {issue.pin.id}
            </span>
            <Badge intent="danger" size="xs">
              Not registered
            </Badge>
          </div>
          <p className="text-xs leading-5 text-secondary">
            {partial
              ? 'Paused count incomplete.'
              : number(issue.pin.paused) + ' paused.'}{' '}
            Verify the registration and code compatibility before resuming any
            calls.
          </p>
          <Link
            variant="secondary-button"
            target="_blank"
            size="xs"
            href={pinHref(baseUrl, issue.service, issue.pin.id)}
          >
            <span className="flex items-center gap-1">
              Inspect unfinished invocations{' '}
              <Icon name={IconName.ArrowUpRight} size="xs" />
            </span>
          </Link>
        </div>
      ) : null}
      <DeploymentComparison service={issue.service} data={deployments} />
      {'handler' in issue && (
        <Examples issue={issue} automatic={automatic} watch={watch} />
      )}
    </Card>
  );
}
