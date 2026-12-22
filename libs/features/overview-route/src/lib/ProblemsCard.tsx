import { useMemo, useState } from 'react';
import {
  getInvocationStatusLabel,
  type InvocationComputedStatus2,
} from '@restate/data-access-admin-api-spec';
import {
  InvocationStatusBadge,
  NeutralStatusBadge,
} from '@restate/features-invocation-ui';
import { ServiceTarget } from '@restate/features-service-target';
import { Button } from '@restate/ui-button';
import { Callout } from '@restate/ui-callout';
import { Card, CardHeader, CardRow } from '@restate/ui-card';
import { Icon, IconName } from '@restate/ui-icons';
import { issueIconStyles } from '@restate/ui-issue-banner';
import { Link } from '@restate/ui-link';
import { Skeleton } from '@restate/ui-loading';
import { Cell, PanelTable, type PanelTableColumn } from '@restate/ui-table';
import {
  TableDate,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  TruncateWithTooltip,
} from '@restate/ui-tooltip';
import { formatNumber, formatPlurals } from '@restate/util-intl';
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
  type ProblemTarget,
} from './problems';

type KindStatus = {
  status?: InvocationComputedStatus2;
  label?: string;
  time: string;
};

const WAITING: KindStatus = {
  status: 'new',
  label: 'Waiting',
  time: 'Oldest due',
};

const KINDS: Record<ProblemKind, KindStatus> = {
  paused: { status: 'paused', time: 'Paused since' },
  'backing-off': { status: 'backing-off', time: 'Failing since' },
  retrying: { status: 'running', time: 'Failing since' },
  failing: { status: 'failed', time: 'Last failure' },
  stopped: { label: 'Unfinished', time: 'Last completion' },
  deployment: { label: 'Unfinished', time: 'Pinned since' },
  key: WAITING,
  capacity: WAITING,
  limit: WAITING,
  waiting: WAITING,
  'running-long': { status: 'running', time: 'Oldest start' },
};

type ColumnId =
  | 'problem'
  | 'target'
  | 'status'
  | 'invocations'
  | 'since'
  | 'example';

const COLUMNS = [
  {
    id: 'problem',
    name: 'Problem',
    isRowHeader: true,
    defaultWidth: '5fr',
    minWidth: 240,
  },
  { id: 'target', name: 'Target', defaultWidth: '3fr', minWidth: 160 },
  { id: 'status', name: 'Status', width: 104 },
  { id: 'invocations', name: 'Invocations', numeric: true, width: 104 },
  { id: 'since', name: 'Since', width: 112 },
  { id: 'example', name: 'Example', width: 96, hideLabel: true },
] satisfies PanelTableColumn<ColumnId>[];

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

const styles = tv({
  slots: {
    table: 'min-w-0 [--cp-toolbar-top:0px] [--cp-toolbar-tuck:0px]',
    row: 'cursor-pointer',
    problem: 'flex min-w-0 items-center gap-2.5 pl-1',
    severity: 'flex size-3.5 shrink-0 justify-center',
    calm: 'flex shrink-0 text-success',
    text: 'flex min-w-0 flex-auto flex-col',
    title: 'text-0.5xs leading-4.5 font-medium text-secondary',
    detail: 'flex min-w-0 items-center gap-1 text-2xs font-normal text-muted',
    narrow:
      'truncate text-2xs font-normal text-muted tabular-nums @min-[39rem]:hidden',
    target: 'flex min-w-0 items-center gap-1.5 text-2xs text-muted',
    more: 'relative z-10 -my-1 inline-flex shrink-0 whitespace-nowrap',
    example:
      'relative z-10 inline-flex items-center gap-0.5 rounded-lg border-none bg-transparent px-1.5 py-0.5 text-xs font-normal text-muted no-underline shadow-none hover:bg-tint-subtle hover:text-secondary',
  },
});

const {
  table,
  row: rowClass,
  problem: problemClass,
  severity: severityClass,
  calm,
  text,
  title: titleClass,
  detail,
  narrow,
  target: targetClass,
  more,
  example,
} = styles();

function getTargetName({ service, handler }: ProblemTarget) {
  return [service, handler].filter(Boolean).join('/');
}

function getStatusLabel({ kind }: Problem) {
  const { status, label } = KINDS[kind];
  return label ?? (status && getInvocationStatusLabel(status)) ?? '';
}

function MoreList({
  label,
  items,
}: {
  label: string;
  items: { id: string; name: string; count?: number }[];
}) {
  return (
    <Tooltip>
      <TooltipTrigger>
        <Button variant="ghost" size="xs" className={more()}>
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

function SeverityIcon({ severity }: { severity: Problem['severity'] }) {
  return (
    <span className={severityClass()}>
      {severity === 'low' ? (
        <Icon name={IconName.Info} size="sm" tone="subtle" />
      ) : (
        <Icon
          name={IconName.TriangleAlert}
          className={issueIconStyles({
            severity: severity === 'high' ? 'high' : 'low',
          })}
        />
      )}
    </span>
  );
}

function ProblemCell({ problem }: { problem: Problem }) {
  const { targets, title, severity, details, causes } = problem;
  const [main] = targets;
  const [, ...otherCauses] = causes;
  const summary = details.filter(Boolean).join(' · ');
  return (
    <div className={problemClass()}>
      <SeverityIcon severity={severity} />
      <div className={text()}>
        <TruncateWithTooltip className={titleClass()} hideCopy>
          {title}
        </TruncateWithTooltip>
        {(summary || otherCauses.length > 0) && (
          <div className={detail()}>
            {summary && (
              <TruncateWithTooltip hideCopy>{summary}</TruncateWithTooltip>
            )}
            {otherCauses.length > 0 && (
              <MoreList
                label={`${formatNumber(otherCauses.length)} other ${formatPlurals(otherCauses.length, { one: 'error', other: 'errors' })}`}
                items={otherCauses.map((other) => ({
                  id: other.key,
                  name: getCauseTitle(other),
                }))}
              />
            )}
          </div>
        )}
        <div className={narrow()}>
          {[
            `${formatCount(problem)} ${getStatusLabel(problem).toLowerCase()}`,
            main && getTargetName(main),
            targets.length > 1 && `+${formatNumber(targets.length - 1)}`,
          ]
            .filter(Boolean)
            .join(' · ')}
        </div>
      </div>
    </div>
  );
}

function TargetCell({ targets }: { targets: ProblemTarget[] }) {
  const [main, ...others] = targets;
  if (!main) return null;
  return (
    <div className={targetClass()}>
      <ServiceTarget
        service={main.service}
        handler={main.handler}
        showHandler={Boolean(main.handler)}
        links={false}
        density="tight"
        className="flex-initial"
      />
      {others.length > 0 && (
        <MoreList
          label={`+${formatNumber(others.length)}`}
          items={others
            .toSorted((a, b) => b.count - a.count)
            .map((target) => ({
              id: getTargetName(target),
              name: getTargetName(target),
              count: target.count,
            }))}
        />
      )}
    </div>
  );
}

function renderProblemCell(
  problem: Problem,
  column: PanelTableColumn<ColumnId>,
  baseUrl: string,
) {
  const { status, label, time } = KINDS[problem.kind];
  const [cause] = problem.causes;
  switch (column.id) {
    case 'problem':
      return (
        <Cell>
          <ProblemCell problem={problem} />
        </Cell>
      );
    case 'target':
      return (
        <Cell>
          <TargetCell targets={problem.targets} />
        </Cell>
      );
    case 'status':
      return (
        <Cell>
          {status ? (
            <InvocationStatusBadge
              status={status}
              label={label}
              density="fit"
            />
          ) : (
            <NeutralStatusBadge density="fit">{label}</NeutralStatusBadge>
          )}
        </Cell>
      );
    case 'invocations':
      return <Cell numeric>{formatCount(problem)}</Cell>;
    case 'since':
      return (
        <Cell>
          <TableDate
            value={problem.since}
            tooltipTitle={time}
            pastPrefix={problem.kind === 'failing' ? 'last ' : undefined}
          />
        </Cell>
      );
    case 'example':
      return (
        <Cell>
          {cause && (
            <Link
              href={`${baseUrl}/invocations/${encodeURIComponent(cause.invocationId)}`}
              variant="secondary"
              aria-label={`Open an example of ${problem.title}`}
              className={example()}
            >
              Example
              <Icon name={IconName.ChevronRight} size="sm" />
            </Link>
          )}
        </Cell>
      );
  }
}

export function ProblemsCard({ className }: { className?: string }) {
  const {
    problems,
    baseUrl,
    linkParams,
    attentionUnavailable,
    isAttentionLoading,
    isAttentionFetching,
    refetchAttention,
  } = useOverviewContext();
  const [limit, setLimit] = useState(COLLAPSED_ROWS);
  const shown = isAttentionLoading ? [] : problems;
  const visible = useMemo(
    () => getVisibleProblems(isAttentionLoading ? [] : problems, limit),
    [isAttentionLoading, limit, problems],
  );
  const hidden = shown.length - visible.length;
  const unavailable = attentionUnavailable.map(
    (check) => UNAVAILABLE_LABELS[check] ?? check,
  );
  return (
    <Card className={className}>
      <CardHeader
        title="Problems"
        icon={IconName.TriangleAlert}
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
          <Skeleton shape="text" className="h-3 w-56" />
        </CardRow>
      )}
      {!isAttentionLoading && !shown.length && !unavailable.length && (
        <CardRow>
          <span className={calm()}>
            <Icon name={IconName.CircleCheck} size="sm" />
          </span>
          <span className="text-xs text-muted">Nothing needs attention</span>
        </CardRow>
      )}
      {visible.length > 0 && (
        <div className={table()}>
          <PanelTable
            aria-label="Problems"
            columns={COLUMNS}
            columnWidthsStorageKey="overview-problems-col-widths"
            items={visible}
            virtualized={false}
            bodyDependencies={[visible, baseUrl]}
            rowClassName={rowClass()}
            getRowHref={(id) => {
              const problem = visible.find((item) => item.id === id);
              return problem && getProblemHref(problem, baseUrl, linkParams);
            }}
            renderCell={(problem, column) =>
              renderProblemCell(problem, column, baseUrl)
            }
          />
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
