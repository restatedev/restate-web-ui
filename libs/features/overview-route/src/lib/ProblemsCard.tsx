import { useState } from 'react';
import { ServiceTarget } from '@restate/features-service-target';
import { Badge, type BadgeIntent } from '@restate/ui-badge';
import { Button } from '@restate/ui-button';
import { Callout } from '@restate/ui-callout';
import { Card, CardHeader, CardLinkRow, CardRow } from '@restate/ui-card';
import { Icon, IconName } from '@restate/ui-icons';
import { Link } from '@restate/ui-link';
import { Skeleton } from '@restate/ui-loading';
import {
  DateTooltip,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@restate/ui-tooltip';
import {
  formatNumber,
  formatPlurals,
  formatShortDate,
  formatShortTime,
} from '@restate/util-intl';
import { tv } from '@restate/util-styles';
import { useOverviewContext } from './OverviewContext';
import {
  COLLAPSED_ROWS,
  EXPANDED_PAGE_SIZE,
  formatCount,
  getCauseTitle,
  getProblemHref,
  getVisibleProblems,
  type Problem,
  type ProblemKind,
  type ProblemSeverity,
  type ProblemTarget,
} from './problems';

const KINDS: Record<
  ProblemKind,
  { icon: IconName; action: string; time: string }
> = {
  paused: { icon: IconName.Pause, action: 'Open paused', time: 'Since' },
  'backing-off': {
    icon: IconName.Retry,
    action: 'Open backoffs',
    time: 'Since',
  },
  retrying: { icon: IconName.Retry, action: 'Open running', time: 'Since' },
  failing: {
    icon: IconName.CircleX,
    action: 'Open failures',
    time: 'Last failure',
  },
  stopped: {
    icon: IconName.CircleStop,
    action: 'Open unfinished',
    time: 'Last completion',
  },
  deployment: {
    icon: IconName.Box,
    action: 'Open pinned',
    time: 'Since',
  },
  key: { icon: IconName.Security, action: 'Open holders', time: 'Oldest due' },
  capacity: {
    icon: IconName.Hourglass,
    action: 'Open inbox',
    time: 'Oldest due',
  },
  limit: {
    icon: IconName.Hourglass,
    action: 'Open inbox',
    time: 'Oldest due',
  },
  waiting: {
    icon: IconName.Hourglass,
    action: 'Open inbox',
    time: 'Oldest due',
  },
  'running-long': {
    icon: IconName.Timer,
    action: 'Open running',
    time: 'Oldest start',
  },
};

const INTENTS: Record<ProblemSeverity, BadgeIntent> = {
  high: 'danger',
  medium: 'warning',
  low: 'neutral',
};

const UNAVAILABLE_LABELS: Record<string, string> = {
  attention: 'invocation checks',
  problems: 'paused and backing-off invocations',
  retries: 'fast retries',
  running: 'running invocations',
  stats: 'service statistics',
  completions: 'recent completions',
  deployments: 'deployment pins',
  errors: 'error messages',
  waiting: 'due invocations',
  blocked: 'queue blockers',
  holders: 'lock holders',
  partial: 'blockers beyond the first 10,000 queues',
};

const MAX_LISTED = 12;

const rowStyles = tv({
  slots: {
    grid: 'grid min-w-0 flex-[1_1_100%] grid-cols-[1rem_minmax(0,1fr)_auto] items-center gap-x-3 py-1 @min-[36rem]/problems:grid-cols-[1rem_minmax(0,1fr)_auto_8rem] @min-[59rem]/problems:grid-cols-[1rem_minmax(0,1fr)_13rem_4.5rem_6.5rem_8rem]',
    title: 'line-clamp-2 text-xs font-medium wrap-anywhere text-tertiary',
    detail: 'text-2xs wrap-anywhere text-muted',
    wide: 'hidden min-w-0 @min-[59rem]/problems:block',
    narrow: 'text-2xs wrap-anywhere text-muted @min-[59rem]/problems:hidden',
    target: 'flex min-w-0 items-center gap-1 text-2xs text-muted',
    time: 'flex flex-col items-end text-2xs text-muted tabular-nums',
    date: 'relative z-10',
    action: 'hidden w-full justify-center @min-[36rem]/problems:flex',
    more: 'inline-block shrink-0 rounded-xs p-0 text-2xs font-normal whitespace-nowrap text-muted underline decoration-faint decoration-dashed decoration-from-font underline-offset-[0.2em]',
    count: 'justify-self-end',
  },
});

function getTargetName({ service, handler }: ProblemTarget) {
  return [service, handler].filter(Boolean).join('/');
}

function getAction({ kind, link }: Problem) {
  if (link.type === 'queue') return 'Open queue';
  if (link.type === 'invocation') return 'Open holder';
  return KINDS[kind].action;
}

function MoreList({
  label,
  items,
}: {
  label: string;
  items: { id: string; name: string; count?: number }[];
}) {
  const { more } = rowStyles();
  return (
    <Tooltip>
      <TooltipTrigger>
        <Button variant="icon" className={more()}>
          {label}
        </Button>
      </TooltipTrigger>
      <TooltipContent size="sm">
        <span className="flex flex-col gap-0.5 text-xs">
          {items.slice(0, MAX_LISTED).map(({ id, name, count }) => (
            <span key={id} className="flex justify-between gap-4">
              <span>{name}</span>
              {count !== undefined && (
                <span className="tabular-nums">{formatNumber(count)}</span>
              )}
            </span>
          ))}
          {items.length > MAX_LISTED && (
            <span>and {formatNumber(items.length - MAX_LISTED)} more</span>
          )}
        </span>
      </TooltipContent>
    </Tooltip>
  );
}

function ProblemRow({ problem, asOf }: { problem: Problem; asOf?: string }) {
  const { baseUrl, linkParams } = useOverviewContext();
  const { title, targets, causes, details } = problem;
  const [main, ...otherTargets] = targets;
  const [cause, ...otherCauses] = causes;
  const href = getProblemHref(problem, baseUrl, linkParams);
  const kind = KINDS[problem.kind];
  const action = getAction(problem);
  const date = problem.since ? new Date(problem.since) : undefined;
  const reference = asOf ? new Date(asOf) : date;
  const time =
    date &&
    reference &&
    (date.toDateString() === reference.toDateString()
      ? formatShortTime(date)
      : formatShortDate(date, reference));
  const count = formatCount(problem);
  const targetName = main ? getTargetName(main) : '';
  const moreTargets =
    otherTargets.length > 0 ? `+${formatNumber(otherTargets.length)}` : '';
  const styles = rowStyles();
  return (
    <CardLinkRow
      href={href}
      allowsInteractiveChildren
      aria-label={[
        title,
        [targetName, moreTargets].filter(Boolean).join(' '),
        `${count}. ${action}`,
      ].join(', ')}
    >
      <span className={styles.grid()}>
        <Icon name={kind.icon} size="sm" tone="subtle" />
        <span className="flex min-w-0 flex-col">
          <span className={styles.title()}>{title}</span>
          <span className={styles.narrow()}>
            {targetName} {moreTargets}
            {time && ` · ${kind.time} ${time}`}
          </span>
          <span className={styles.detail()}>
            {details.join(' · ')}
            {otherCauses.length > 0 && (
              <>
                {' · '}
                <MoreList
                  label={`${formatNumber(otherCauses.length)} other ${formatPlurals(otherCauses.length, { one: 'error', other: 'errors' })}`}
                  items={otherCauses.map((other) => ({
                    id: other.key,
                    name: getCauseTitle(other),
                  }))}
                />
              </>
            )}
            {cause && (
              <span className="whitespace-nowrap">
                {' · '}
                <Link
                  href={`${baseUrl}/invocations/${encodeURIComponent(cause.invocationId)}`}
                >
                  Example
                </Link>
              </span>
            )}
          </span>
        </span>
        <span className={styles.wide()}>
          {main && (
            <span className={styles.target()}>
              <ServiceTarget
                service={main.service}
                handler={main.handler}
                showHandler={Boolean(main.handler)}
                links={false}
                className="max-w-full flex-initial"
              />
              {moreTargets && (
                <MoreList
                  label={moreTargets}
                  items={otherTargets
                    .toSorted((a, b) => b.count - a.count)
                    .map((target) => ({
                      id: getTargetName(target),
                      name: getTargetName(target),
                      count: target.count,
                    }))}
                />
              )}
            </span>
          )}
        </span>
        <span className={styles.count()}>
          <Badge intent={INTENTS[problem.severity]} size="xs">
            {count}
          </Badge>
        </span>
        <span className={styles.wide()}>
          {date && (
            <span className={styles.time()}>
              {kind.time}
              <DateTooltip
                date={date}
                title={kind.time}
                className={styles.date()}
              >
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
    problems,
    problemsAsOf,
    attentionUnavailable,
    isAttentionLoading,
    isAttentionFetching,
    refetchAttention,
  } = useOverviewContext();
  const [limit, setLimit] = useState(COLLAPSED_ROWS);
  const shown = isAttentionLoading ? [] : problems;
  const visible = getVisibleProblems(shown, limit);
  const hidden = shown.length - visible.length;
  const unavailable = attentionUnavailable.map(
    (check) => UNAVAILABLE_LABELS[check] ?? check,
  );
  return (
    <Card className={className}>
      <CardHeader
        title="Problems"
        titleAddon={
          shown.length > 0 ? (
            <span className="text-2xs text-subtle tabular-nums">
              {formatNumber(shown.length)}
            </span>
          ) : undefined
        }
      />
      {unavailable.length > 0 && (
        <div className="p-2">
          <Callout intent="warning" title="Some checks are incomplete">
            <span className="flex flex-wrap items-center gap-2">
              Missing {unavailable.join(', ')}.
              <Button
                variant="secondary"
                size="xs"
                disabled={isAttentionFetching}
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
      {!isAttentionLoading && !shown.length && !unavailable.length && (
        <CardRow>
          <span className="text-xs text-muted">Nothing needs attention</span>
        </CardRow>
      )}
      {shown.length > 0 && (
        <div className="@container/problems flex flex-col pb-1">
          {visible.map((problem) => (
            <ProblemRow
              key={problem.id}
              problem={problem}
              asOf={problemsAsOf}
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
    </Card>
  );
}
