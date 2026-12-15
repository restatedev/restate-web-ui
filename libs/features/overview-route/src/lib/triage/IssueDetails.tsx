import type { ReactNode } from 'react';
import { useState } from 'react';
import { useRestateContext } from '@restate/features-restate-context';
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
      href={`${baseUrl}/invocations/${encodeURIComponent(id)}`}
      target="_blank"
      aria-label={'Open invocation ' + id}
    >
      {children ?? (
        <span className="font-mono text-xs">
          {id.slice(0, 9)}…{id.slice(-6)}
        </span>
      )}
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
    return (
      <tr key={id} className="border-t border-default">
        <td className="py-2 text-left">
          <div className="flex flex-wrap items-center gap-x-1.5">
            {pin ? (
              <Link
                target="_blank"
                aria-label={'Inspect ' + id}
                href={pinHref(baseUrl, service, id)}
              >
                <span title={id} className="font-mono">
                  {id.slice(0, 6)}…{id.slice(-5)}
                </span>
              </Link>
            ) : (
              <span title={id} className="font-mono">
                {id.slice(0, 6)}…{id.slice(-5)}
              </span>
            )}
            <Badge
              size="xs"
              intent={state === 'Missing' ? 'danger' : 'neutral'}
            >
              {state}
            </Badge>
          </div>
        </td>
        {[pin?.total, pin?.paused, pin?.retrying].map((n, i) => (
          <td key={i}>
            {data.partial ? (n ? number(n) + '+' : '—') : number(n ?? 0)}
          </td>
        ))}
      </tr>
    );
  });
  return (
    <section className="space-y-2 border-t border-default bg-subtle px-5 py-4">
      <h3 className="text-sm font-semibold">
        Deployment pins{' '}
        <span className="font-normal text-muted">
          · {service} · all handlers
        </span>
      </h3>
      <div className="overflow-auto">
        <table className="w-full text-right text-xs text-secondary tabular-nums">
          <thead className="text-muted">
            <tr>
              <th className="pb-2 text-left font-medium">Deployment</th>
              <th className="px-1 pb-2 font-medium">Open</th>
              <th className="pb-2 font-medium">Paused</th>
              <th className="pb-2 pl-1 font-medium">Backing off</th>
            </tr>
          </thead>
          <tbody>
            {rows}
            {showUnpinned && unattributed.total > 0 && (
              <tr className="border-t border-default">
                <td className="py-2 text-left">Unpinned ≈</td>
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
      <p className="text-xs leading-5 text-muted">
        {!showUnpinned
          ? 'Unpinned count unavailable. The two snapshots may differ.'
          : unattributed.total > 0
            ? 'Unpinned is the difference between two snapshots. It does not identify which deployment ran a call.'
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
  if (!entries.length) return <p>No matching calls at this check.</p>;
  const cohort = entries.slice(0, 50);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-xs font-medium text-tertiary">
          Snapshot at {clock(selectedAt)}
        </h4>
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
      <div className="divide-y divide-default rounded-lg border border-default bg-subtle px-3">
        {entries.slice(0, limit).map((e) => (
          <div key={e.entry_id} className="space-y-1 py-2">
            <div className="flex flex-wrap items-center justify-between gap-1">
              <InvocationLink id={e.entry_id} />
              <span className="text-xs text-muted">
                {e.dueAt ? 'Due' : 'Changed'}{' '}
                <RelativeDate
                  live
                  date={e.dueAt ?? e.transitioned_at}
                  title={e.dueAt ? 'Due since' : 'Entered status'}
                />
              </span>
            </div>
            {!e.dueAt && (
              <div className="text-xs text-tertiary">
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
              <p className="text-xs leading-5 text-secondary">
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
    <div className="space-y-4">
      <div className="space-y-1 text-sm leading-5 text-secondary">
        {queue.head && queue.blockedOn && (
          <p>
            The <InvocationLink id={queue.head}>head invocation</InvocationLink>{' '}
            was waiting for{' '}
            {queue.blockedOn === 'lock'
              ? 'a lock'
              : queue.blockedOn.replaceAll('_', ' ')}
            .
          </p>
        )}
        {queue.holder && (
          <p>
            Held at check by <InvocationLink id={queue.holder.entry_id} /> ·{' '}
            {queue.holder.status}
            {queue.acquiredAt && (
              <>
                {' '}
                · acquired{' '}
                <RelativeDate
                  date={queue.acquiredAt}
                  title="Lock acquired"
                  live
                />
              </>
            )}
          </p>
        )}
        <p className="text-xs text-muted">
          {queue.scope ?? 'Unscoped'} · {queue.future} with a future start or
          retry excluded
        </p>
      </div>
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
    <div className="space-y-3">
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
          Open in Invocations ↗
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
  return (
    <div className="overflow-hidden rounded-xl border border-default bg-surface shadow-xs">
      <div className="space-y-4 p-5">
        <div className="space-y-1">
          <div className="text-xs font-medium text-muted">
            {issue.kind === 'queue'
              ? 'Queue'
              : issue.kind === 'missing'
                ? 'Deployment'
                : 'Handler'}
          </div>
          <h2 className="text-lg font-semibold tracking-tight text-primary">
            {titleFor(issue)}
          </h2>
          <p className="text-sm text-secondary">
            {partial ? 'At least ' : ''}
            {number(issue.count)}{' '}
            {issue.kind === 'queue'
              ? 'due at the last check'
              : issue.kind === 'missing'
                ? 'pinned to a deployment missing from the registry'
                : issue.kind === 'paused'
                  ? 'paused across all scopes'
                  : 'backing off across all scopes'}
          </p>
        </div>
        {issue.kind === 'queue' ? (
          <QueueDetails
            queue={issue.queue}
            watch={watch}
            selectedAt={selectedAt}
          />
        ) : issue.kind === 'missing' ? (
          <div className="space-y-3">
            <p className="font-mono text-xs">{issue.pin.id}</p>
            <p className="text-sm leading-5 text-secondary">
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
              Inspect unfinished invocations ↗
            </Link>
          </div>
        ) : null}
      </div>
      <DeploymentComparison service={issue.service} data={deployments} />
      {'handler' in issue && (
        <div className="border-t border-default p-5">
          <Examples issue={issue} automatic={automatic} watch={watch} />
        </div>
      )}
    </div>
  );
}
