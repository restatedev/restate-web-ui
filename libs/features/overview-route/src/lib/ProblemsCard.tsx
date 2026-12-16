import { useState } from 'react';
import { ServiceTarget } from '@restate/features-service-target';
import { Badge, type BadgeIntent } from '@restate/ui-badge';
import { Button } from '@restate/ui-button';
import { Callout } from '@restate/ui-callout';
import { Card, CardHeader, CardLinkRow, CardRow } from '@restate/ui-card';
import { Icon, IconName } from '@restate/ui-icons';
import { Link } from '@restate/ui-link';
import { Skeleton } from '@restate/ui-loading';
import { DateTooltip } from '@restate/ui-tooltip';
import {
  formatNumber,
  formatShortDate,
  formatShortTime,
} from '@restate/util-intl';
import { tv } from '@restate/util-styles';
import { useOverviewContext } from './OverviewContext';
import {
  getProblemHref,
  getLiveProblemCounts,
  getProblems,
  getVisibleProblems,
  COLLAPSED_ROWS,
  EXPANDED_PAGE_SIZE,
  type Problem,
  type ProblemKind,
} from './problems';

const KINDS: Record<
  ProblemKind,
  {
    icon: IconName;
    intent: BadgeIntent;
    title: string;
    action: string;
    time: string;
  }
> = {
  blocking: {
    icon: IconName.Security,
    intent: 'danger',
    title: 'Waiting for a key',
    action: 'Open holder',
    time: 'Oldest due',
  },
  paused: {
    icon: IconName.Pause,
    intent: 'warning',
    title: 'Paused',
    action: 'Review paused',
    time: 'Oldest pause',
  },
  'removed-deployment': {
    icon: IconName.Pause,
    intent: 'danger',
    title: 'Pinned to an unregistered deployment',
    action: 'Review pinned',
    time: '',
  },
  failed: {
    icon: IconName.CircleX,
    intent: 'danger',
    title: 'Failed in the last hour',
    action: 'Open failures',
    time: 'Last failure',
  },
  retrying: {
    icon: IconName.Retry,
    intent: 'neutral',
    title: 'Backing off',
    action: 'Open backoffs',
    time: 'Oldest backoff',
  },
  'retrying-running': {
    icon: IconName.Retry,
    intent: 'neutral',
    title: 'Running after a recorded backoff',
    action: 'Open running',
    time: 'Oldest start',
  },
  'running-long': {
    icon: IconName.Timer,
    intent: 'neutral',
    title: 'Current attempt running for at least 15 min',
    action: 'All running',
    time: 'Oldest start',
  },
  waiting: {
    icon: IconName.Hourglass,
    intent: 'neutral',
    title: 'Due in the inbox',
    action: 'Open queue',
    time: 'Oldest due',
  },
};

const UNAVAILABLE_LABELS: Record<string, string> = {
  attention: 'invocation checks',
  problems: 'paused and backing-off invocations',
  running: 'running invocations',
  failures: 'recent outcomes',
  deployments: 'deployment pins',
  holders: 'lock holders',
  blocked: 'queue blockers',
  waiting: 'due invocations',
  partial: 'blockers beyond the first 10,000 queues',
  examples: 'error examples',
};

const rowStyles = tv({
  slots: {
    grid: 'grid min-w-0 flex-[1_1_100%] grid-cols-[1rem_minmax(0,1fr)_auto] items-center gap-x-3 py-1 @min-[36rem]/problems:grid-cols-[1rem_minmax(0,1fr)_auto_7.5rem] @min-[59rem]/problems:grid-cols-[1rem_minmax(0,1fr)_13rem_5rem_7.5rem_7.5rem]',
    detail: 'text-2xs [overflow-wrap:anywhere] text-muted',
    wide: 'hidden min-w-0 @min-[59rem]/problems:block',
    narrow:
      'text-2xs [overflow-wrap:anywhere] text-muted @min-[59rem]/problems:hidden',
    action: 'hidden w-full @min-[36rem]/problems:flex',
    example: 'relative z-10 max-w-full truncate',
    count: 'justify-self-end',
  },
});

function description(problem: Problem) {
  if (problem.kind === 'removed-deployment')
    return [
      problem.deployment,
      ...Object.entries(problem.byStatus ?? {}).map(
        ([status, count]) => `${formatNumber(count)} ${status}`,
      ),
    ].join(' · ');
  if (problem.kind === 'failed') {
    const previous = problem.previousCompleted
      ? `${formatNumber(problem.previousFailed ?? 0)} of ${formatNumber(problem.previousCompleted)} failed in the preceding hour`
      : 'No retained completions in the preceding hour';
    const percent = (problem.failureRate ?? 0) * 100;
    const rate =
      percent > 0 && percent < 0.1
        ? '<0.1'
        : formatNumber(Math.round(percent * 10) / 10);
    return `${formatNumber(problem.count)} of ${formatNumber(problem.completed ?? 0)} retained completions (${rate}%) · ${previous}`;
  }
  if (problem.kind === 'running-long')
    return 'Opens all running invocations, oldest start first';
  if (problem.kind === 'retrying-running')
    return 'A recorded backoff can be from an earlier attempt';
  const recent = problem.recent;
  if (recent === undefined) return undefined;
  const event = problem.wait
    ? 'became due'
    : problem.kind === 'paused'
      ? 'paused'
      : 'entered their current backoff';
  return [
    problem.wait?.scope && `Scope ${problem.wait.scope}`,
    `${formatNumber(recent)} ${event} in the last hour`,
  ]
    .filter(Boolean)
    .join(' · ');
}

function ProblemRow({ problem, asOf }: { problem: Problem; asOf?: string }) {
  const { baseUrl, linkParams } = useOverviewContext();
  const href = getProblemHref(problem, baseUrl, linkParams, asOf);
  const kind = KINDS[problem.kind];
  const title = problem.reason ?? kind.title;
  const detail = description(problem);
  const target = [problem.service, problem.handler].filter(Boolean).join('/');
  const extra = (problem.services?.length ?? 1) - 1;
  const more = extra > 0 ? ` +${formatNumber(extra)}` : '';
  const at = problem.lastFailedAt ?? problem.oldestAt;
  const date = at ? new Date(at) : undefined;
  const reference = asOf ? new Date(asOf) : date;
  const time =
    date &&
    reference &&
    (date.toDateString() === reference.toDateString()
      ? formatShortTime(date)
      : formatShortDate(date, reference));
  const action =
    problem.wait && !problem.wait.holder
      ? problem.wait.queueId
        ? 'Open queue'
        : 'All inbox'
      : kind.action;
  const styles = rowStyles();
  const count = formatNumber(problem.count);
  return (
    <CardLinkRow
      href={href}
      allowsInteractiveChildren
      aria-label={`${title}, ${target}${more}, ${count}. ${action}`}
    >
      <span className={styles.grid()}>
        <Icon name={kind.icon} size="sm" tone="subtle" />
        <span className="flex min-w-0 flex-col">
          <span className="text-xs font-medium [overflow-wrap:anywhere] text-tertiary">
            {title}
          </span>
          <span className={styles.narrow()}>
            {target}
            {more}
            {time && ` · ${kind.time} ${time}`}
          </span>
          {detail && <span className={styles.detail()}>{detail}</span>}
          {problem.error && (
            <span className="flex min-w-0 gap-1 text-2xs text-muted">
              Example
              <Link
                className={styles.example()}
                href={`${baseUrl}/invocations/${encodeURIComponent(problem.error.invocationId)}`}
              >
                {problem.error.message}
              </Link>
            </span>
          )}
        </span>
        <span className={styles.wide()}>
          <span className="flex min-w-0 items-center gap-1 text-2xs text-muted">
            <ServiceTarget
              service={problem.service}
              handler={problem.handler}
              showHandler={Boolean(problem.handler)}
              links={false}
              className="max-w-full flex-initial"
            />
            {more}
          </span>
        </span>
        <span className={styles.count()}>
          <Badge intent={kind.intent} size="xs">
            {count}
            {problem.wait ? ' due' : ''}
          </Badge>
        </span>
        <span className={styles.wide()}>
          {date && (
            <span className="flex flex-col items-end text-2xs text-muted tabular-nums">
              {kind.time}
              <DateTooltip date={date} title={kind.time}>
                {time}
              </DateTooltip>
            </span>
          )}
        </span>
        <Link
          href={href}
          variant="secondary-button"
          size="xs"
          className={styles.action()}
        >
          {action}
        </Link>
      </span>
    </CardLinkRow>
  );
}

export function ProblemsCard({ className }: { className?: string }) {
  const {
    baseUrl,
    attentionGroups,
    attentionAsOf,
    attentionUnavailable,
    waitingServices,
    waitingAsOf,
    isAttentionLoading,
    refetchAttention,
    detailsAsOf,
    refreshDetails,
    canLoadDetails,
    isSummaryLoading,
  } = useOverviewContext();
  const [limit, setLimit] = useState(COLLAPSED_ROWS);
  const problems = getProblems(
    attentionGroups ?? [],
    waitingServices ?? [],
    waitingAsOf,
  );
  const visible = getVisibleProblems(problems, limit);
  const hidden = problems.length - visible.length;
  const unavailable = attentionUnavailable.map(
    (check) => UNAVAILABLE_LABELS[check] ?? check,
  );
  const asOf = detailsAsOf ?? attentionAsOf;
  const counts = getLiveProblemCounts(attentionGroups, attentionUnavailable);
  const [previous, setPrevious] = useState<{
    asOf: string;
    baseUrl: string;
    counts: NonNullable<typeof counts>;
  }>();
  const loadDetails = () => {
    if (counts && asOf) setPrevious({ asOf, baseUrl, counts });
    refreshDetails();
  };
  return (
    <Card className={className}>
      <CardHeader
        title="Problems"
        titleAddon={
          problems.length > 0 ? (
            <span className="text-2xs text-subtle tabular-nums">
              {formatNumber(problems.length)}
            </span>
          ) : undefined
        }
        action={
          detailsAsOf && (
            <Button
              size="xs"
              variant="ghost"
              disabled={isAttentionLoading}
              onClick={loadDetails}
            >
              <Icon name={IconName.Retry} size="xs" />
              Refresh checks
            </Button>
          )
        }
      />
      {!canLoadDetails && !isSummaryLoading && (
        <CardRow>
          <span className="flex w-full flex-wrap items-center justify-between gap-2 text-xs text-muted">
            {detailsAsOf
              ? 'Refreshing details and changing the chart range can be slow on large environments.'
              : 'Showing current counts. Queue, running and completion checks can be slow on large environments.'}
            {!detailsAsOf && (
              <Button size="xs" variant="secondary" onClick={loadDetails}>
                Load details once
              </Button>
            )}
          </span>
        </CardRow>
      )}
      {counts &&
        previous &&
        previous.baseUrl === baseUrl &&
        previous.asOf !== asOf && (
          <CardRow>
            <span className="text-xs text-muted tabular-nums">
              Since{' '}
              <DateTooltip
                date={new Date(previous.asOf)}
                title="Previous check"
              >
                {formatShortTime(new Date(previous.asOf))}
              </DateTooltip>
              {' · '}Paused {formatNumber(previous.counts.paused)} →{' '}
              {formatNumber(counts.paused)}
              {' · '}Backing off {formatNumber(previous.counts.backingOff)} →{' '}
              {formatNumber(counts.backingOff)}
              {' · '}Pinned to missing deployments{' '}
              {formatNumber(previous.counts.missingDeployment)} →{' '}
              {formatNumber(counts.missingDeployment)}
            </span>
          </CardRow>
        )}
      {unavailable.length > 0 && (
        <div className="p-2">
          <Callout intent="warning" title="Some checks are incomplete">
            <span className="flex flex-wrap items-center gap-2">
              Missing {unavailable.join(', ')}.
              <Button
                variant="secondary"
                size="xs"
                disabled={isAttentionLoading}
                onClick={refetchAttention}
              >
                Retry
              </Button>
            </span>
          </Callout>
        </div>
      )}
      {isAttentionLoading && (
        <CardRow>
          <Skeleton shape="text" className="h-3 w-full" />
        </CardRow>
      )}
      {!isAttentionLoading && !problems.length && !unavailable.length && (
        <CardRow>
          <span className="text-xs text-muted">
            {detailsAsOf
              ? 'No matches in the completed checks.'
              : 'No paused or backing-off invocations or unregistered deployment pins.'}
          </span>
        </CardRow>
      )}
      {problems.length > 0 && (
        <div className="@container/problems flex flex-col pb-1">
          {visible.map((problem) => (
            <ProblemRow
              key={JSON.stringify([
                problem.kind,
                problem.service,
                problem.handler,
                problem.deployment,
                problem.wait?.queueId,
              ])}
              problem={problem}
              asOf={asOf}
            />
          ))}
        </div>
      )}
      {(hidden > 0 || limit > COLLAPSED_ROWS) && (
        <CardRow>
          {hidden > 0 && (
            <Button
              variant="ghost"
              size="xs"
              onClick={() => setLimit(limit + EXPANDED_PAGE_SIZE)}
            >
              Show {formatNumber(Math.min(hidden, EXPANDED_PAGE_SIZE))} more
            </Button>
          )}
          {limit > COLLAPSED_ROWS && (
            <Button
              variant="ghost"
              size="xs"
              onClick={() => setLimit(COLLAPSED_ROWS)}
            >
              Show less
            </Button>
          )}
        </CardRow>
      )}
      {asOf && (
        <CardRow>
          <span className="text-2xs text-muted">
            {detailsAsOf ? 'Detailed checks' : 'Counts'} at{' '}
            <DateTooltip date={new Date(asOf)} title="Checked at">
              {formatShortTime(new Date(asOf))}
            </DateTooltip>
            . Groups can overlap.
            {detailsAsOf &&
              ' Recent counts include only current members. Completed results depend on retention.'}
          </span>
        </CardRow>
      )}
    </Card>
  );
}
