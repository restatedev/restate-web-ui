import { LimitPanelTable } from './LimitPanelTable';
import { LIMIT_LIST_QUERY_SIZE } from './limits.constants';
import type {
  useListUserLimits,
  UserLimitRow,
} from '@restate/data-access-admin-api-hooks';
import {
  createLimitRuleHref,
  LimitCounterTarget,
  LimitRuleTarget,
  LimitValue,
  RULE_LEVEL_COLUMN_WIDTH,
  RuleLevelExplainer,
  RuleLevelValue,
  type RuleLevel,
} from '@restate/features-vqueue-ui';
import { Badge } from '@restate/ui-badge';
import { Icon, IconName } from '@restate/ui-icons';
import { Link } from '@restate/ui-link';
import { Cell, type PanelTableColumn } from '@restate/ui-table';
import { HoverTooltip, InlineTooltip } from '@restate/ui-tooltip';
import {
  formatNumber,
  formatPercentageWithoutFraction,
} from '@restate/util-intl';
import { tv } from '@restate/util-styles';
import { useMemo, type ReactNode } from 'react';
import type { SortDescriptor } from 'react-aria-components';
import {
  limitRulesForPatternHref,
  type LimitCounterIdentity,
  vqueuesForLimitCounterHref,
} from './navigation';
import { getCounterUsageRatio } from './counterUsage';

type CounterColumn =
  | 'counter'
  | 'level'
  | 'limit'
  | 'usage'
  | 'waiting'
  | 'pattern';

interface CounterRow extends UserLimitRow {
  id: string;
  identity?: LimitCounterIdentity;
  counterHref?: string;
  ruleHref?: string;
  resolvedLevel: RuleLevel;
}

const RULE_COUNTER_COLUMNS: PanelTableColumn<CounterColumn>[] = [
  {
    id: 'counter',
    name: 'Limit counter',
    isRowHeader: true,
    allowsSorting: true,
    defaultWidth: '3fr',
    minWidth: 220,
  },
  {
    id: 'usage',
    name: 'Usage',
    numeric: true,
    allowsSorting: true,
    preferredSortDirection: 'descending',
    defaultWidth: '2fr',
    minWidth: 96,
    maxWidth: 250,
  },
  {
    id: 'waiting',
    name: <WaitingQueuesExplainer />,
    numeric: true,
    menuLabel: 'Waiting',
    allowsSorting: true,
    preferredSortDirection: 'descending',
    defaultWidth: '1fr',
    minWidth: 96,
    maxWidth: 120,
  },
];

const ALL_COUNTER_COLUMNS: PanelTableColumn<CounterColumn>[] = [
  {
    id: 'counter',
    name: 'Limit counter',
    isRowHeader: true,
    allowsSorting: true,
    defaultWidth: '3fr',
    minWidth: 220,
  },
  {
    id: 'usage',
    name: 'Usage',
    numeric: true,
    allowsSorting: true,
    preferredSortDirection: 'descending',
    defaultWidth: '2fr',
    minWidth: 96,
    maxWidth: 150,
  },
  {
    id: 'limit',
    name: 'Limit',
    numeric: true,
    defaultWidth: '2fr',
    minWidth: 140,
    maxWidth: 160,
  },
  {
    id: 'waiting',
    name: <WaitingQueuesExplainer />,
    numeric: true,
    menuLabel: 'Waiting',
    allowsSorting: true,
    preferredSortDirection: 'descending',
    defaultWidth: '1fr',
    minWidth: 96,
    maxWidth: 120,
  },
  {
    id: 'pattern',
    name: 'Rule pattern',
    allowsSorting: true,
    defaultWidth: '3fr',
    minWidth: 210,
  },
  {
    id: 'level',
    name: <RuleLevelExplainer />,
    menuLabel: 'Level',
    width: RULE_LEVEL_COLUMN_WIDTH,
  },
];

const capacityStyles = tv({
  slots: {
    root: 'ml-auto flex w-full max-w-52 items-center gap-2',
    track:
      'flex h-3 min-w-0 flex-1 overflow-hidden rounded-lg border border-default bg-muted p-0.5',
    fill: 'h-full rounded-full outline-1 transition-[width]',
    value: 'shrink-0 text-right text-xs font-medium text-tertiary tabular-nums',
  },
  variants: {
    saturated: {
      true: { fill: 'bg-pending-emphasis outline-pending-strong' },
      false: { fill: 'bg-accent-emphasis outline-accent-strong' },
    },
    showLimit: {
      true: { value: 'min-w-16' },
      false: { value: 'min-w-9' },
    },
  },
});

const rowStyles = tv({
  base: 'cursor-default transition-none [content-visibility:auto]',
});

function WaitingQueuesExplainer() {
  return (
    <InlineTooltip
      variant="indicator-button"
      title="VQueues waiting for capacity"
      ariaLabel="Explain waiting VQueues"
      description={
        <p className="max-w-72 text-xs leading-4 text-faint">
          VQueues enter this limit counter’s waiter set after a permit check
          fails. Each VQueue waits only at its narrowest constrained limit
          counter.
        </p>
      }
    >
      Waiting
    </InlineTooltip>
  );
}

export function counterIdentity(
  row: UserLimitRow,
): LimitCounterIdentity | undefined {
  if (!row.scope) return undefined;
  return {
    scope: row.scope,
    ...(row.l1 ? { l1: row.l1 } : {}),
    ...(row.l2 ? { l2: row.l2 } : {}),
  };
}

function counterLevel(row: UserLimitRow): RuleLevel {
  if (row.l2) return 'level2';
  if (row.l1) return 'level1';
  return 'scope';
}

function toCounterRows(
  counters: UserLimitRow[],
  baseUrl: string,
): CounterRow[] {
  return counters.map((counter) => {
    const identity = counterIdentity(counter);
    return {
      ...counter,
      id: JSON.stringify([
        counter.scope,
        counter.l1,
        counter.l2,
        counter.level,
      ]),
      resolvedLevel: counterLevel(counter),
      ...(identity
        ? {
            identity,
            counterHref: vqueuesForLimitCounterHref(baseUrl, identity),
          }
        : {}),
      ...(counter.rule_pattern
        ? {
            ruleHref: limitRulesForPatternHref(baseUrl, counter.rule_pattern),
          }
        : {}),
    };
  });
}

function CapacityCell({
  row,
  showLimit,
}: {
  row: UserLimitRow;
  showLimit: boolean;
}) {
  const usage = row.usage;
  if (usage == null) return <span className="text-subtle">—</span>;
  const limit = row.concurrency_limit;
  const ratio = getCounterUsageRatio(row);
  const percentage = Math.min((ratio ?? 0) * 100, 100);
  const saturated = limit != null && usage >= limit;
  const { root, track, fill, value } = capacityStyles({
    saturated,
    showLimit,
  });
  const label =
    limit == null
      ? `${formatNumber(usage)} in use with no limit`
      : `${formatNumber(usage)} of ${formatNumber(limit)} in use`;
  const bar = (
    <div className={track()} role="img" aria-label={label}>
      {limit != null && usage > 0 && (
        <div
          className={fill()}
          style={{ width: `${Math.max(3, percentage)}%` }}
          aria-hidden
        />
      )}
    </div>
  );

  return (
    <div className={root()}>
      <HoverTooltip content={label} className="min-w-0 flex-1">
        {bar}
      </HoverTooltip>
      {showLimit && (
        <span className={value()} aria-hidden>
          {formatNumber(usage)} <span className="text-faint">/</span>{' '}
          {limit == null ? '∞' : formatNumber(limit)}
        </span>
      )}
      {!showLimit && (
        <span className={value()} aria-hidden>
          {ratio == null
            ? '—'
            : Number.isFinite(ratio)
              ? formatPercentageWithoutFraction(ratio)
              : '>100%'}
        </span>
      )}
    </div>
  );
}

function WaitingQueuesCell({ value }: { value?: number | null }) {
  if (value == null || value === 0) {
    return (
      <span className="inline-block border border-transparent px-1.5 text-xs font-medium text-faint tabular-nums">
        {value ?? '—'}
      </span>
    );
  }
  return (
    <Badge
      intent="warning"
      size="sm"
      className="font-semibold tabular-nums"
      aria-label={`${formatNumber(value)} waiting VQueues`}
    >
      {formatNumber(value)}
    </Badge>
  );
}

function renderCounterCell(
  row: CounterRow,
  column: PanelTableColumn<CounterColumn>,
  variant: 'rule' | 'all',
) {
  switch (column.id) {
    case 'counter':
      return (
        <Cell overflow="visible">
          {row.identity ? (
            <LimitCounterTarget
              {...row.identity}
              href={row.counterHref}
              variant="table"
              usage={row.usage}
              limit={row.concurrency_limit}
            />
          ) : (
            <span className="text-subtle">Unknown limit counter</span>
          )}
        </Cell>
      );
    case 'level':
      return (
        <Cell>
          <RuleLevelValue level={row.resolvedLevel} />
        </Cell>
      );
    case 'limit':
      return (
        <Cell numeric>
          <LimitValue value={row.concurrency_limit} />
        </Cell>
      );
    case 'usage':
      return (
        <Cell numeric>
          <CapacityCell row={row} showLimit={variant === 'rule'} />
        </Cell>
      );
    case 'waiting':
      return (
        <Cell numeric>
          <WaitingQueuesCell value={row.num_waiters} />
        </Cell>
      );
    case 'pattern':
      return (
        <Cell overflow="visible">
          {row.rule_pattern ? (
            <LimitRuleTarget
              pattern={row.rule_pattern}
              href={row.ruleHref}
              variant="table"
              className="w-fit"
            />
          ) : row.identity ? (
            <Link
              href={createLimitRuleHref(
                [row.identity.scope, row.identity.l1, row.identity.l2]
                  .filter(Boolean)
                  .join('/'),
              )}
              variant="secondary"
              className="inline-flex items-center gap-1 text-0.5xs text-muted no-underline hover:text-secondary"
            >
              <Icon name={IconName.Plus} size="xs" />
              Create rule
            </Link>
          ) : (
            <span className="text-faint">—</span>
          )}
        </Cell>
      );
  }
}

export interface CounterTableProps {
  ariaLabel: string;
  counters: ReturnType<typeof useListUserLimits>;
  baseUrl: string;
  variant?: 'rule' | 'all';
  numOfRows?: number;
  toolbar?: ReactNode;
  caption?: ReactNode;
  emptyPlaceholder?: ReactNode;
  dependencies?: unknown[];
  sortDescriptor?: SortDescriptor;
  onSortChange: (descriptor: SortDescriptor | undefined) => void;
}

export function CounterTable({
  ariaLabel,
  counters,
  baseUrl,
  variant = 'rule',
  numOfRows,
  toolbar,
  caption,
  emptyPlaceholder,
  dependencies,
  sortDescriptor,
  onSortChange,
}: CounterTableProps) {
  const columns =
    variant === 'all' ? ALL_COUNTER_COLUMNS : RULE_COUNTER_COLUMNS;
  const pages = useMemo(
    () =>
      counters.pages?.map(
        (page) =>
          page && {
            limit: LIMIT_LIST_QUERY_SIZE,
            fetchedAt: page.fetchedAt,
            rows: toCounterRows(page.limits, baseUrl),
          },
      ),
    [baseUrl, counters.pages],
  );

  return (
    <LimitPanelTable
      aria-label={ariaLabel}
      label="limit counters"
      columns={columns}
      pages={pages}
      pagination={counters}
      onSortForPagination={
        sortDescriptor?.column === 'counter'
          ? undefined
          : () => onSortChange({ column: 'counter', direction: 'ascending' })
      }
      columnWidthsStorageKey="counters-user-col-widths"
      numOfRows={numOfRows}
      sortDescriptor={sortDescriptor}
      onSortChange={onSortChange}
      bodyDependencies={[...(dependencies ?? []), counters.error]}
      rowHref={(row) => row.counterHref}
      rowClassName={rowStyles()}
      toolbar={toolbar}
      caption={caption}
      emptyPlaceholder={emptyPlaceholder}
      renderCell={(row, column) => renderCounterCell(row, column, variant)}
    />
  );
}
