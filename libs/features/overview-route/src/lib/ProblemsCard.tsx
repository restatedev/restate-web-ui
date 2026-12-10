import { useState } from 'react';
import { useBatchOperations } from '@restate/features-batch-operations';
import { useInvocationFilterSchema } from '@restate/features-invocations-route';
import { ServiceTarget } from '@restate/features-service-target';
import type { FilterItem } from '@restate/data-access-admin-api-spec';
import { Badge, type BadgeIntent } from '@restate/ui-badge';
import { Button } from '@restate/ui-button';
import { Callout } from '@restate/ui-callout';
import { Card, CardHeader, CardLinkRow, CardRow } from '@restate/ui-card';
import { ErrorBanner } from '@restate/ui-error';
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
  getProblems,
  getResumeFilters,
  getVisibleProblems,
  type Problem,
  type ProblemKind,
} from './problems';

type KindDisplay = {
  icon: IconName;
  intent: BadgeIntent;
  noun: string;
  action: string;
  fallback: string;
  detail?: string;
};

const KINDS: Record<ProblemKind, KindDisplay> = {
  blocking: {
    icon: IconName.Security,
    intent: 'danger',
    noun: 'waiting',
    action: 'Open holders',
    fallback: 'Keys held by other invocations',
    detail: 'Others wait in the inbox until these keys are released',
  },
  paused: {
    icon: IconName.Pause,
    intent: 'warning',
    noun: 'paused',
    action: 'Resume…',
    fallback: 'Paused until someone resumes them',
    detail: 'Paused until someone resumes them',
  },
  'removed-deployment': {
    icon: IconName.Pause,
    intent: 'warning',
    noun: 'pinned',
    action: 'Resume…',
    fallback: 'Pinned to a deleted deployment',
  },
  failed: {
    icon: IconName.CircleX,
    intent: 'danger',
    noun: 'failed',
    action: 'Open failures',
    fallback: 'Failing more than usual',
  },
  'failure-rate': {
    icon: IconName.CircleX,
    intent: 'danger',
    noun: 'failed',
    action: 'Open failures',
    fallback: 'Failure rate above usual',
  },
  retrying: {
    icon: IconName.Retry,
    intent: 'neutral',
    noun: 'backing off',
    action: 'Open backoffs',
    fallback: 'Backing off after failed attempts',
    detail: 'Backing off between attempts',
  },
  'retrying-running': {
    icon: IconName.Retry,
    intent: 'neutral',
    noun: 'running',
    action: 'Open backoffs',
    fallback: 'Running again after failed attempts',
    detail: 'Running again after failed attempts',
  },
  'running-long': {
    icon: IconName.Timer,
    intent: 'neutral',
    noun: 'running',
    action: 'Open running',
    fallback: 'Running for over 15 min without errors',
  },
  waiting: {
    icon: IconName.Hourglass,
    intent: 'neutral',
    noun: 'waiting',
    action: 'Open waiting',
    fallback: 'Waiting for over 5 min',
    detail: 'Due for over 5 min and still waiting in the inbox',
  },
};

const CHECKED =
  'Checked held keys, limits, paused, failing and backing-off invocations, long runs and deleted deployments.';

const UNAVAILABLE_LABELS: Record<string, string> = {
  running: 'running invocations',
  failures: 'failures in the last hour',
  deployments: 'deleted deployments',
  holders: 'lock holders',
  blocked: 'why invocations wait',
};

const problemStyles = tv({
  slots: {
    list: '@container/problems flex flex-col pb-1',
    head: 'hidden gap-3 px-3 pt-1.5 pb-0.5 text-2xs text-subtle @min-[60rem]/problems:flex',
    headSpacer: 'w-2 shrink-0',
    headChevron: 'w-4 shrink-0',
    grid: 'grid min-w-0 flex-[1_1_100%] grid-cols-[1rem_minmax(0,1fr)_auto] items-center gap-x-3 py-1 @min-[32rem]/problems:grid-cols-[1rem_minmax(0,1fr)_auto_7rem] @min-[60rem]/problems:grid-cols-[1rem_minmax(0,1fr)_12rem_7.5rem_4.5rem_4.5rem_7rem]',
    cause: 'flex min-w-0 flex-col',
    title: 'truncate text-xs font-medium text-tertiary',
    detail: 'hidden truncate text-2xs text-muted @min-[60rem]/problems:block',
    meta: 'flex flex-wrap gap-x-1 text-2xs text-muted tabular-nums @min-[60rem]/problems:hidden',
    metaPart: 'max-w-full truncate',
    where: 'hidden min-w-0 items-center gap-1 @min-[60rem]/problems:flex',
    more: 'shrink-0 text-2xs text-subtle tabular-nums',
    count: 'justify-self-end',
    number:
      'hidden justify-self-end text-2xs whitespace-nowrap text-muted tabular-nums @min-[60rem]/problems:block',
    action: 'hidden @min-[32rem]/problems:flex',
    fill: 'w-full',
    target: 'max-w-full flex-initial',
    lift: 'relative z-10',
  },
});

const headStyles = tv({
  base: 'grid min-w-0 flex-[1_1_100%] grid-cols-[1rem_minmax(0,1fr)_12rem_7.5rem_4.5rem_4.5rem_7rem] gap-x-3',
  slots: {
    right: 'text-right',
  },
});

function formatPercent(rate: number) {
  const percent = rate * 100;
  return `${formatNumber(percent < 10 ? Math.round(percent * 10) / 10 : Math.round(percent))}%`;
}

function getMore({ handlers, services }: Problem) {
  return Math.max((handlers ?? services ?? []).length - 1, 0);
}

function whereText(
  problem: Problem,
  formatMore = (more: number) => `+${formatNumber(more)}`,
) {
  if (problem.kind === 'failure-rate') return 'All services';
  const more = getMore(problem);
  const where = `${problem.service}${problem.handler ? `/${problem.handler}` : ''}`;
  return more > 0 ? `${where} ${formatMore(more)}` : where;
}

function titleText(problem: Problem) {
  if (problem.kind === 'removed-deployment') {
    return KINDS[problem.kind].fallback;
  }
  return (
    problem.error?.message ?? problem.reason ?? KINDS[problem.kind].fallback
  );
}

function newText(recent: number | undefined, suffix = '') {
  if (recent === undefined) return undefined;
  return recent > 0 ? `+${formatNumber(recent)}${suffix}` : 'none';
}

function sinceText(oldestAt: string | undefined, asOf: string | undefined) {
  if (!oldestAt) return undefined;
  const date = new Date(oldestAt);
  const reference = asOf ? new Date(asOf) : new Date();
  return date.toDateString() === reference.toDateString()
    ? formatShortTime(date)
    : formatShortDate(date, reference);
}

function Title({ problem }: { problem: Problem }) {
  const { error } = problem;
  const code =
    problem.kind !== 'removed-deployment' &&
    error?.code !== undefined &&
    error.code !== 500 &&
    !error.message.includes(String(error.code))
      ? error.code
      : undefined;
  return (
    <>
      {code !== undefined && (
        <code className="mr-1.5 font-mono text-subtle">{code}</code>
      )}
      {titleText(problem)}
    </>
  );
}

function Detail({ problem }: { problem: Problem }) {
  if (problem.kind === 'removed-deployment') {
    return problem.deployment ? (
      <>
        Deployment <code className="font-mono">{problem.deployment}</code> was
        deleted. Resume them on the latest deployment
      </>
    ) : null;
  }
  if (problem.kind === 'failed') {
    if (problem.failureRate === undefined) return null;
    return (
      <>
        {formatPercent(problem.failureRate)} of invocations failed in the last
        hour
        {problem.usualFailureRate !== undefined &&
          `, usually ${formatPercent(problem.usualFailureRate)}`}
      </>
    );
  }
  if (problem.kind === 'failure-rate') {
    return problem.failureRate !== undefined && problem.completed ? (
      <>
        {formatPercent(problem.failureRate)} of{' '}
        {formatNumber(problem.completed)} completed invocations did not succeed
      </>
    ) : null;
  }
  const { detail } = KINDS[problem.kind];
  const hasOwnTitle = Boolean(problem.error ?? problem.reason);
  return hasOwnTitle && detail ? <>{detail}</> : null;
}

function Since({ problem, asOf }: { problem: Problem; asOf?: string }) {
  const styles = problemStyles();
  const text = sinceText(problem.oldestAt, asOf);
  if (!text || !problem.oldestAt) return <>—</>;
  return (
    <DateTooltip
      date={new Date(problem.oldestAt)}
      title="Since"
      className={styles.lift()}
    >
      {text}
    </DateTooltip>
  );
}

function ProblemRow({
  problem,
  href,
  asOf,
  onResume,
}: {
  problem: Problem;
  href: string;
  asOf?: string;
  onResume: (filters: FilterItem[]) => void;
}) {
  const styles = problemStyles();
  const kind = KINDS[problem.kind];
  const more = getMore(problem);
  const resumeFilters = getResumeFilters(problem);
  const since = sinceText(problem.oldestAt, asOf);
  const recent = newText(problem.recent, ' in 1 h');
  const count = `${formatNumber(problem.count)} ${kind.noun}`;
  const meta = [
    whereText(problem),
    since && `since ${since}`,
    recent && (recent === 'none' ? 'none new in 1 h' : recent),
  ].filter((part): part is string => Boolean(part));
  const label = [
    titleText(problem),
    count,
    whereText(problem, (more) => `and ${formatNumber(more)} more`),
  ].join(', ');
  return (
    <CardLinkRow href={href} allowsInteractiveChildren aria-label={label}>
      <span className={styles.grid()}>
        <Icon name={kind.icon} size="sm" tone="subtle" />
        <span className={styles.cause()}>
          <span className={styles.title()}>
            <Title problem={problem} />
          </span>
          <span className={styles.detail()}>
            <Detail problem={problem} />
          </span>
          <span className={styles.meta()}>
            {meta.map((part, index) => (
              <span key={part} className={styles.metaPart()}>
                {index < meta.length - 1 ? `${part} ·` : part}
              </span>
            ))}
          </span>
        </span>
        <span className={styles.where()}>
          {problem.kind === 'failure-rate' ? (
            <span className="text-xs text-tertiary">All services</span>
          ) : (
            <ServiceTarget
              service={problem.service}
              handler={problem.handler}
              showHandler={Boolean(problem.handler)}
              links={false}
              className={styles.target()}
            />
          )}
          {more > 0 && (
            <span className={styles.more()}>
              +{formatNumber(more)}
              <span className="sr-only">
                {' '}
                more {problem.services ? 'services' : 'handlers'}
              </span>
            </span>
          )}
        </span>
        <span className={styles.count()}>
          <Badge intent={kind.intent} size="xs">
            {count}
          </Badge>
        </span>
        <span className={styles.number()}>
          {newText(problem.recent) ?? '—'}
        </span>
        <span className={styles.number()}>
          <Since problem={problem} asOf={asOf} />
        </span>
        <span className={styles.action()}>
          {resumeFilters ? (
            <Button
              variant="secondary"
              size="xs"
              className={styles.fill()}
              onClick={() => onResume(resumeFilters)}
            >
              {kind.action}
            </Button>
          ) : (
            <Link
              href={href}
              variant="secondary-button"
              size="xs"
              className={styles.fill()}
            >
              {kind.action}
            </Link>
          )}
        </span>
      </span>
    </CardLinkRow>
  );
}

function ColumnHeads() {
  const styles = problemStyles();
  const head = headStyles();
  return (
    <div className={styles.head()} aria-hidden>
      <span className={head.base()}>
        <span />
        <span>Cause</span>
        <span>Where</span>
        <span className={head.right()}>Affected</span>
        <span className={head.right()}>New in 1 h</span>
        <span className={head.right()}>Since</span>
        <span />
      </span>
      <span className={styles.headSpacer()} />
      <span className={styles.headChevron()} />
    </div>
  );
}

export function ProblemsCard({ className }: { className?: string }) {
  const {
    baseUrl,
    linkParams,
    attentionGroups,
    attentionAsOf,
    attentionUnavailable,
    waitingServices,
    waitingAsOf,
    failureRateProblem,
    isAttentionLoading,
    isAttentionError,
    attentionError,
    refetchAttention,
  } = useOverviewContext();
  const { batchResume } = useBatchOperations();
  const { schema } = useInvocationFilterSchema();
  const [isExpanded, setIsExpanded] = useState(false);
  const problems = getProblems(
    attentionGroups ?? [],
    waitingServices ?? [],
    waitingAsOf,
    failureRateProblem,
  );
  const visible = getVisibleProblems(problems, isExpanded);
  const hidden = problems.length - visible.length;
  const styles = problemStyles();
  const asOf = attentionAsOf ?? waitingAsOf;
  const unavailable = attentionUnavailable.map(
    (check) => UNAVAILABLE_LABELS[check] ?? check,
  );
  const isReady = !isAttentionError && !isAttentionLoading;

  return (
    <Card className={className}>
      <CardHeader
        title="Problems"
        titleAddon={
          isReady && problems.length > 0 ? (
            <span className="text-2xs text-subtle tabular-nums">
              {formatNumber(problems.length)}
            </span>
          ) : undefined
        }
      />
      {isAttentionError ? (
        <div className="p-2">
          <ErrorBanner error={attentionError} />
        </div>
      ) : isAttentionLoading ? (
        Array.from({ length: 3 }, (_, index) => (
          <CardRow key={index}>
            <Skeleton shape="text" className="h-3 w-full" />
          </CardRow>
        ))
      ) : (
        <>
          {unavailable.length > 0 && (
            <div className="p-2">
              <Callout intent="warning" title="Some checks could not run">
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  Missing: {unavailable.join(', ')}.
                  <Button
                    variant="secondary"
                    onClick={() => refetchAttention()}
                  >
                    Retry
                  </Button>
                </span>
              </Callout>
            </div>
          )}
          {problems.length === 0 ? (
            unavailable.length === 0 && (
              <CardRow>
                <span className="flex items-start gap-2 py-1">
                  <Icon name={IconName.CircleCheck} size="sm" tone="subtle" />
                  <span className="flex flex-col">
                    <span className="text-xs font-medium text-tertiary">
                      Nothing needs attention
                    </span>
                    <span className="text-2xs text-muted">{CHECKED}</span>
                  </span>
                </span>
              </CardRow>
            )
          ) : (
            <div className={styles.list()}>
              <ColumnHeads />
              {visible.map((problem) => (
                <ProblemRow
                  key={[
                    problem.kind,
                    problem.service,
                    problem.handler ?? '',
                    problem.deployment ?? '',
                    problem.error?.message ?? '',
                  ].join('\x00')}
                  problem={problem}
                  asOf={asOf}
                  href={getProblemHref(problem, baseUrl, linkParams, asOf)}
                  onResume={(filters) => batchResume({ filters }, schema)}
                />
              ))}
            </div>
          )}
          {(isExpanded || hidden > 0) && (
            <CardRow>
              <Button variant="ghost" onClick={() => setIsExpanded((v) => !v)}>
                <Icon
                  name={isExpanded ? IconName.ChevronUp : IconName.ChevronDown}
                  size="xs"
                />
                {isExpanded ? 'Show less' : `Show ${formatNumber(hidden)} more`}
              </Button>
            </CardRow>
          )}
        </>
      )}
    </Card>
  );
}
