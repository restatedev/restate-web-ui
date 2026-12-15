import { useRef, useState } from 'react';
import { useFocusable } from 'react-aria';
import { INVOCATION_STATUSES } from '@restate/data-access-admin-api-spec';
import { InvocationStatusBadge } from '@restate/features-invocation-ui';
import { ServiceTargetContent } from '@restate/features-service-target';
import {
  buildStatusEntries,
  getStatusFillStyle,
  InvocationsBreakdownTooltipContent,
  StackedStatusBar,
  STATUS_LABELS,
} from '@restate/features-status-chart';
import { Badge } from '@restate/ui-badge';
import { Button } from '@restate/ui-button';
import { Card, CardHeader, CardRow } from '@restate/ui-card';
import { Icon, IconName } from '@restate/ui-icons';
import { Cell, PanelTable, type PanelTableColumn } from '@restate/ui-table';
import {
  Tooltip,
  TooltipTrigger,
  TooltipContent,
  TruncateMiddle,
  TruncateWithTooltip,
} from '@restate/ui-tooltip';
import { SegmentedControl } from '@restate/ui-tabs';
import { InvocationLink } from './IssueDetails';
import {
  clock,
  compareWindows,
  count,
  matchWatch,
  number,
  type Result,
  type Snapshot,
  type Watch,
} from './triageModel';
import { useTriageQuery } from './useTriageQuery';

function Status({ status }: { status: string }) {
  const known = INVOCATION_STATUSES.find((s) => s === status);
  return known ? (
    <InvocationStatusBadge status={known} density="fit" />
  ) : (
    <Badge intent="neutral" size="sm">
      Unknown
    </Badge>
  );
}

const watchColumns: PanelTableColumn[] = [
  {
    id: 'id',
    name: 'Invocation',
    isRowHeader: true,
    minWidth: 190,
    defaultWidth: '2fr',
  },
  { id: 'before', name: 'At selection', minWidth: 125 },
  { id: 'now', name: 'Current status', minWidth: 125 },
  { id: 'at', name: 'Last change', minWidth: 155 },
];

export function WatchResults({
  watch,
  stop,
}: {
  watch: Watch;
  stop: () => void;
}) {
  const check = useTriageQuery({
    check: 'watch',
    ids: watch.entries.map((e) => e.entry_id),
  });
  const rows = matchWatch(watch.entries, check.data?.entries ?? []);
  const counts = [
    'succeeded',
    'failed',
    'cancelled',
    'killed',
    'paused',
    'backing-off',
    'unknown',
  ].map((status) => ({ status, n: count(rows, status) }));
  const open = rows.length - counts.reduce((sum, c) => sum + c.n, 0);
  const [filter, setFilter] = useState('all');
  const filtered = rows.filter(
    (r) =>
      filter === 'all' ||
      r.status === filter ||
      (filter === 'in progress' && !counts.some((c) => c.status === r.status)),
  );

  return (
    <>
      <Card className="mx-2 mb-3">
        <CardHeader
          title="Watched invocations"
          icon={IconName.Eye}
          titleAddon={<Badge size="xs">{rows.length}</Badge>}
        />
        <CardRow variant="hero">
          <div className="flex w-full min-w-0 flex-wrap items-center gap-2">
            <div className="min-w-0 flex-auto">
              <div className="text-sm font-semibold wrap-anywhere">
                {watch.title}
              </div>
              <div className="text-xs text-muted tabular-nums">
                Selected at {clock(watch.selectedAt)} ·{' '}
                {check.dataUpdatedAt
                  ? 'Checked at ' + clock(check.dataUpdatedAt)
                  : 'Waiting for first check'}
              </div>
            </div>
            <div className="flex gap-2">
              <Button
                variant="secondary"
                size="xs"
                disabled={check.isFetching}
                onClick={() => check.refetch()}
              >
                <span className="flex items-center gap-1">
                  <Icon name={IconName.Retry} size="xs" /> Check now
                </span>
              </Button>
              <Button variant="secondary" size="xs" onClick={stop}>
                Stop watching
              </Button>
            </div>
          </div>
        </CardRow>
        {check.data?.slow && !check.isError && (
          <CardRow>
            <p role="status" className="text-xs text-warning-strong">
              Slow read. Automatic checks paused. Use Check now to try again.
            </p>
          </CardRow>
        )}
        {check.isError && (
          <CardRow>
            <p role="alert" className="text-xs text-danger-strong">
              Check failed. Automatic checks paused.{' '}
              {check.data
                ? 'Showing the last successful check.'
                : 'Results unavailable.'}
            </p>
          </CardRow>
        )}
        {check.data && (
          <CardRow>
            <div className="min-w-0 overflow-x-auto py-1" aria-live="polite">
              <SegmentedControl
                size="md"
                label="Filter watched invocations"
                value={filter}
                onChange={setFilter}
                options={[
                  { status: 'all', n: rows.length },
                  ...counts,
                  { status: 'in progress', n: open },
                ]
                  .filter(({ n, status }) => n || status === filter)
                  .map(({ status, n }) => ({
                    value: status,
                    label:
                      STATUS_LABELS[status] ??
                      (status === 'all'
                        ? 'All'
                        : status === 'unknown'
                          ? 'Unknown'
                          : 'In progress'),
                    count: (
                      <Badge
                        size="xs"
                        intent={
                          status === 'succeeded'
                            ? 'success'
                            : status === 'failed'
                              ? 'danger'
                              : status === 'paused' || status === 'backing-off'
                                ? 'warning'
                                : 'neutral'
                        }
                      >
                        {n}
                      </Badge>
                    ),
                  }))}
              />
            </div>
          </CardRow>
        )}
      </Card>
      {check.data &&
        (filtered.length ? (
          <PanelTable
            aria-label="Watched invocations"
            columns={watchColumns}
            items={filtered.map((row) => ({
              ...row,
              id: row.original.entry_id,
            }))}
            getRowHeaderText={(row) => row.id}
            virtualized={false}
            renderCell={({ id, original, status, entry }, col) => {
              if (col.id === 'id')
                return (
                  <Cell>
                    {entry ? (
                      <InvocationLink id={id} />
                    ) : (
                      <span title={id} className="font-mono text-xs text-muted">
                        <TruncateMiddle text={id} />
                      </span>
                    )}
                  </Cell>
                );
              if (col.id === 'before')
                return (
                  <Cell>
                    <Status status={original.status} />
                  </Cell>
                );
              if (col.id === 'now')
                return (
                  <Cell>
                    <Status status={status} />
                  </Cell>
                );
              return (
                <Cell>
                  <span className="text-xs text-tertiary tabular-nums">
                    {entry
                      ? clock(entry.transitioned_at)
                      : 'Missing or replaced'}
                  </span>
                </Cell>
              );
            }}
          />
        ) : (
          <div className="flex flex-wrap items-center gap-3 px-4 py-3">
            <p role="status" className="text-xs text-secondary">
              No watched invocations match “{filter.replace('-', ' ')}”.
            </p>
            <Button
              size="xs"
              variant="secondary"
              onClick={() => setFilter('all')}
            >
              Clear filter
            </Button>
          </div>
        ))}
      <p className="px-4 py-3 text-xs leading-5 text-muted">
        Checks the same invocations every 10 seconds while this view is open.
        Leaving Investigate clears the selection. Missing or replaced records
        are unknown.
      </p>
    </>
  );
}

const outcomes = ['failed', 'succeeded', 'cancelled', 'killed'];
const fiveMinutes = 300_000;
const shortTime = (time: number) => clock(time).slice(0, 5);

function summary(rows: Result[], statuses = outcomes) {
  return buildStatusEntries(
    statuses.map((status) => ({ status, count: count(rows, status) })),
  );
}

function resultCounts(rows: Result[], statuses = outcomes) {
  return summary(rows, statuses)
    .map(({ name, count }) => number(count) + ' ' + name)
    .join(' · ');
}

function Bucket({
  rows,
  start,
  max,
}: {
  rows: Result[];
  start: number;
  max: number;
}) {
  const statuses = summary(rows);
  const title = shortTime(start) + ' – ' + shortTime(start + fiveMinutes);
  const ref = useRef<HTMLSpanElement>(null);
  const { focusableProps } = useFocusable({}, ref);
  return (
    <Tooltip delay={100}>
      <TooltipTrigger>
        <span
          ref={ref}
          {...focusableProps}
          tabIndex={0}
          role="img"
          aria-label={
            title + ', ' + (resultCounts(rows) || 'No retained completions')
          }
          className="flex h-16 min-w-0 flex-col justify-end rounded-md bg-tint-subtle px-0.5 pb-0.5 outline-offset-2 outline-focus hover:bg-tint focus-visible:outline-2"
        >
          {statuses.map((status) => (
            <span
              key={status.name}
              className="min-h-0.5 rounded-xs border first:rounded-t-md last:rounded-b-md"
              style={{
                ...getStatusFillStyle(status),
                borderColor: status.stroke,
                height: (status.count / max) * 100 + '%',
              }}
            />
          ))}
        </span>
      </TooltipTrigger>
      <TooltipContent size="lg">
        {rows.length ? (
          <InvocationsBreakdownTooltipContent
            title={title}
            total={rows.length}
            statuses={statuses}
          />
        ) : (
          <span>{title} · No retained completions</span>
        )}
      </TooltipContent>
    </Tooltip>
  );
}

function Timeline({ rows, end }: { rows: Result[]; end: number }) {
  const start = end - 3600000;
  const buckets = Array.from({ length: 12 }, (): Result[] => []);
  for (const row of rows)
    buckets[
      Math.floor((Date.parse(row.transitioned_at) - start) / fiveMinutes)
    ]?.push(row);
  const max = Math.max(1, ...buckets.map((bucket) => bucket.length));
  return (
    <div className="w-full space-y-2 py-1">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-tertiary tabular-nums">
        <span className="font-medium">Completions per 5 min</span>
        {summary(rows).map((s) => (
          <span key={s.name} className="inline-flex items-center gap-1.5">
            <span
              className="size-2.5 rounded-full border"
              style={{ ...getStatusFillStyle(s), borderColor: s.stroke }}
            />
            {STATUS_LABELS[s.name]}{' '}
            <span className="font-semibold text-secondary">
              {number(s.count)}
            </span>
          </span>
        ))}
      </div>
      <div className="relative grid grid-cols-12 gap-1.5">
        {buckets.map((bucket, i) => (
          <Bucket
            key={i}
            rows={bucket}
            start={start + i * fiveMinutes}
            max={max}
          />
        ))}
        <span
          aria-hidden
          className="pointer-events-none absolute inset-y-0 left-1/2 border-l border-dashed border-strong"
        />
      </div>
      <div className="flex justify-between text-2xs text-muted tabular-nums">
        <span>{shortTime(start)}</span>
        <span>{shortTime(end - 1800000)}</span>
        <span>{shortTime(end)}</span>
      </div>
    </div>
  );
}

function ResultCell({ rows, title }: { rows: Result[]; title: string }) {
  const failures = count(rows, 'failed');
  const denominator = failures + count(rows, 'succeeded');
  if (!denominator) return <span className="text-xs text-muted">—</span>;
  const statuses = summary(rows, ['failed', 'succeeded']);
  return (
    <div className="flex items-center gap-2 text-xs tabular-nums">
      <span className="font-medium text-secondary">
        {number(failures)}{' '}
        <span className="text-muted">/ {number(denominator)}</span>
      </span>
      <StackedStatusBar
        total={denominator}
        statuses={statuses}
        ariaLabel={resultCounts(rows, ['failed', 'succeeded'])}
        className="min-w-10 flex-auto"
        tooltipContent={
          <InvocationsBreakdownTooltipContent
            title={title}
            total={denominator}
            statuses={statuses}
          />
        }
      />
      <span className="w-12 text-right text-tertiary">
        {((100 * failures) / denominator).toFixed(1)}%
      </span>
    </div>
  );
}
export function RecentResults({
  data,
  search,
}: {
  data: Snapshot;
  search: string;
}) {
  const end = Date.parse(data.end ?? '');
  const rows = data.results ?? [];
  const groups = compareWindows(rows, end).filter((g) =>
    (g.service + ' / ' + g.handler).toLowerCase().includes(search),
  );
  const [limit, setLimit] = useState(12);
  const [split, setSplit] = useState<'handler' | 'deployment'>('handler');
  const visible = groups.flatMap((g) =>
    split === 'handler'
      ? [{ ...g, deployment: '' }]
      : [
          ...new Set(
            [...g.latest, ...g.previous].map((r) => r.deployment ?? 'Unpinned'),
          ),
        ].map((deployment) => ({
          ...g,
          deployment,
          latest: g.latest.filter(
            (r) => (r.deployment ?? 'Unpinned') === deployment,
          ),
          previous: g.previous.filter(
            (r) => (r.deployment ?? 'Unpinned') === deployment,
          ),
        })),
  );
  const subset = groups.flatMap((g) => [...g.latest, ...g.previous]);

  const oldest = rows.at(-1)?.transitioned_at;
  const newest = rows[0]?.transitioned_at;

  const middle = shortTime(end - 1800000);
  const previous = shortTime(end - 3600000) + ' – ' + middle;
  const latest = middle + ' – ' + shortTime(end);
  const columns: PanelTableColumn[] = [
    {
      id: 'target',
      name: 'Service / handler',
      isRowHeader: true,
      minWidth: 190,
      defaultWidth: '1.4fr',
    },
    ...(split === 'deployment'
      ? [{ id: 'deployment', name: 'Deployment', minWidth: 140 }]
      : []),
    ...(data.partial
      ? [{ id: 'sample', name: 'Seen in sample', minWidth: 220 }]
      : [
          { id: 'previous', name: previous, minWidth: 178 },
          { id: 'latest', name: latest, minWidth: 178 },
        ]),
    { id: 'failure', name: 'Last failure', minWidth: 108, maxWidth: 146 },
  ];
  const items = visible.slice(0, limit).map((g) => ({
    ...g,
    id: JSON.stringify([g.service, g.handler, g.deployment]),
  }));
  return (
    <>
      <Card className="mx-2 mb-3">
        <CardHeader
          title={data.partial ? 'Sampled results' : 'Recent completions'}
          icon={IconName.ChartNoAxesCombined}
        />
        {!data.partial && subset.length > 0 && (
          <CardRow>
            <Timeline rows={subset} end={end} />
          </CardRow>
        )}
        <CardRow>
          <div className="flex w-full min-w-0 flex-wrap items-center gap-2">
            <div className="min-w-0 flex-auto text-xs text-tertiary">
              {data.partial ? (
                <>
                  <Badge intent="warning" size="xs">
                    Partial
                  </Badge>{' '}
                  Latest {number(rows.length)} retained completions
                  {oldest && newest && (
                    <>
                      {' '}
                      · {clock(oldest)} – {clock(newest)}
                    </>
                  )}
                  . Rates and comparisons unavailable.
                </>
              ) : (
                <>Failure rate per 30 min · Failed / (succeeded + failed)</>
              )}
            </div>
            <SegmentedControl
              label="Break down results"
              value={split}
              onChange={setSplit}
              options={[
                { value: 'handler', label: 'Handler' },
                { value: 'deployment', label: 'Deployment' },
              ]}
            />
          </div>
        </CardRow>
      </Card>
      {items.length ? (
        <PanelTable
          key={split + (data.partial ? 'sample' : 'windows')}
          aria-label={
            data.partial
              ? 'Sampled completions'
              : 'Failure rates by 30-minute window'
          }
          columns={columns}
          items={items}
          virtualized={false}
          getRowHeaderText={(g) => g.service + ' / ' + g.handler}
          renderCell={(g, col) => {
            if (col.id === 'target')
              return (
                <Cell overflow="visible">
                  <ServiceTargetContent
                    service={g.service}
                    handler={g.handler}
                    density="fit"
                  />
                </Cell>
              );
            if (col.id === 'deployment')
              return (
                <Cell>
                  <TruncateWithTooltip
                    copyText={g.deployment}
                    tooltipContent={g.deployment}
                  >
                    <span className="font-mono text-xs text-tertiary">
                      <TruncateMiddle text={g.deployment} />
                    </span>
                  </TruncateWithTooltip>
                </Cell>
              );
            if (col.id === 'previous' || col.id === 'latest')
              return (
                <Cell overflow="visible">
                  <ResultCell
                    rows={g[col.id]}
                    title={col.id === 'latest' ? latest : previous}
                  />
                </Cell>
              );
            const results = [...g.latest, ...g.previous];
            if (col.id === 'sample')
              return (
                <Cell>
                  <div className="text-xs whitespace-normal text-tertiary tabular-nums">
                    {resultCounts(results)}
                  </div>
                </Cell>
              );
            const failed = results.find((e) => e.status === 'failed');
            return (
              <Cell>
                {failed ? (
                  <InvocationLink id={failed.entry_id}>
                    <span className="text-xs tabular-nums">
                      {clock(failed.transitioned_at)}
                    </span>
                  </InvocationLink>
                ) : (
                  <span className="text-muted">—</span>
                )}
              </Cell>
            );
          }}
        />
      ) : (
        <p className="px-4 py-3 text-xs text-secondary">
          {data.partial
            ? 'No matching completions in this sample.'
            : 'No matching retained completions in this hour.'}
        </p>
      )}
      {visible.length > limit && (
        <div className="px-4 pt-3">
          <Button
            size="xs"
            variant="secondary"
            onClick={() => setLimit(limit + 12)}
          >
            Show more ({visible.length - limit})
          </Button>
        </div>
      )}
      <p className="px-4 py-3 text-xs text-muted">
        Times are local. Only retained completions are included.
      </p>
    </>
  );
}
