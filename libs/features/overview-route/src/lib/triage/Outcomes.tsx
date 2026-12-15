import { useState } from 'react';
import { Badge } from '@restate/ui-badge';
import { Button } from '@restate/ui-button';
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
  const [filter, setFilter] = useState('');
  const filtered = rows.filter(
    (r) =>
      !filter ||
      r.status === filter ||
      (filter === 'in progress' && !counts.some((c) => c.status === r.status)),
  );
  return (
    <section className="space-y-4 rounded-xl border border-default bg-surface p-5 shadow-xs">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h2 className="text-lg font-semibold">{watch.title}</h2>
          <p className="text-sm text-tertiary">
            {rows.length} selected at {clock(watch.selectedAt)} ·{' '}
            {check.dataUpdatedAt
              ? 'Checked at ' + clock(check.dataUpdatedAt)
              : 'Waiting for first check'}
          </p>
        </div>
        <div className="flex gap-2">
          <Button
            variant="secondary"
            size="sm"
            disabled={check.isFetching}
            onClick={() => check.refetch()}
          >
            Check now
          </Button>
          <Button variant="secondary" size="sm" onClick={stop}>
            Stop watching
          </Button>
        </div>
      </div>
      {check.data?.slow && !check.isError && (
        <p role="status" className="text-sm text-warning-strong">
          Slow read. Automatic checks paused. Use Check now to try again.
        </p>
      )}
      {check.isError && (
        <div role="alert" className="text-sm text-danger-strong">
          Check failed. Automatic checks paused.{' '}
          {check.data
            ? 'Showing the last successful check.'
            : 'Results unavailable.'}
        </div>
      )}
      {check.data && (
        <>
          <div
            className="flex flex-wrap items-center gap-1.5"
            aria-live="polite"
          >
            {[
              { status: '', n: rows.length },
              ...counts,
              { status: 'in progress', n: open },
            ]
              .filter((c) => c.n || filter === c.status)
              .map(({ status, n }) => (
                <Button
                  key={status}
                  size="sm"
                  variant={filter === status ? 'primary' : 'secondary'}
                  onClick={() => setFilter(status)}
                >
                  {status
                    ? n + ' ' + status.replace('-', ' ')
                    : 'All (' + n + ')'}
                </Button>
              ))}
          </div>
          <div className="divide-y divide-default border-y border-default">
            {filter && filtered.length === 0 && (
              <div className="flex flex-wrap items-center gap-3 py-3">
                <p role="status" className="text-sm text-secondary">
                  No watched invocations match “{filter.replace('-', ' ')}”.
                </p>
                <Button
                  size="xs"
                  variant="secondary"
                  onClick={() => setFilter('')}
                >
                  Clear filter
                </Button>
              </div>
            )}
            {filtered.map(({ original, status, entry }) => (
              <div
                key={original.entry_id}
                className="grid grid-cols-2 items-center gap-2 py-2 text-xs sm:grid-cols-[1fr_1fr_1fr_1fr]"
              >
                {entry ? (
                  <InvocationLink id={original.entry_id} />
                ) : (
                  <span title={original.entry_id}>
                    {original.entry_id.slice(0, 10)}…
                  </span>
                )}
                <span className="text-muted">
                  {original.status.replace('-', ' ')} →
                </span>
                <div>
                  <Badge
                    size="sm"
                    intent={
                      status === 'succeeded'
                        ? 'success'
                        : status === 'failed'
                          ? 'danger'
                          : status === 'unknown'
                            ? 'neutral'
                            : 'warning'
                    }
                  >
                    {status.replace('-', ' ')}
                  </Badge>
                </div>
                <span className="text-tertiary">
                  {entry ? clock(entry.transitioned_at) : 'Missing or replaced'}
                </span>
              </div>
            ))}
          </div>
        </>
      )}
      <p className="text-xs leading-5 text-muted">
        Checks the same invocations every 10 seconds while this view is open.
        Leaving Overview clears the selection. Missing or replaced records are
        unknown.
      </p>
    </section>
  );
}

function resultCounts(rows: Result[], statuses: string[]) {
  return statuses
    .map((status) => ({ status, n: count(rows, status) }))
    .filter(({ n }) => n > 0)
    .map(({ status, n }) => number(n) + ' ' + status)
    .join(' · ');
}

function ResultCell({ rows }: { rows: Result[] }) {
  const failures = count(rows, 'failed');
  const success = count(rows, 'succeeded');
  const denominator = failures + success;
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-baseline gap-x-1.5 text-xs text-muted">
        {denominator > 0 ? (
          <>
            <span className="text-sm font-semibold text-primary">
              {number(failures)} / {number(denominator)}
            </span>
            <span>{((100 * failures) / denominator).toFixed(1)}%</span>
          </>
        ) : (
          <span>—</span>
        )}
      </div>
      {denominator > 0 && (
        <div className="h-1 overflow-hidden rounded-full bg-success-subtle">
          <div
            className="h-full rounded-full bg-danger"
            style={{ width: (100 * failures) / denominator + '%' }}
          />
        </div>
      )}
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
  const excluded = resultCounts(subset, ['cancelled', 'killed']);
  const oldest = rows.at(-1)?.transitioned_at;
  const newest = rows[0]?.transitioned_at;
  return (
    <section className="overflow-hidden rounded-xl border border-default bg-surface shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
        <div className="space-y-1">
          <h2 className="text-base font-semibold">
            {data.partial
              ? 'Latest ' + number(rows.length) + ' retained completions'
              : 'Failure rates by 30-minute window'}
          </h2>
          <p className="text-xs text-muted">
            {data.partial
              ? 'Sample truncated. Rates and comparisons unavailable.'
              : 'Failed / (succeeded + failed)'}
            {excluded && ' · ' + excluded}
          </p>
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
      <div className="overflow-auto">
        <div className="min-w-[590px] divide-y divide-default">
          <div className="grid grid-cols-[2fr_1fr_1fr_1fr] gap-4 bg-subtle px-5 py-2 text-xs font-medium text-tertiary">
            <span>Service / handler</span>
            {data.partial ? (
              <span className="col-span-2">Seen in sample</span>
            ) : (
              <>
                <span>
                  {clock(end - 3600000).slice(0, 5)} –{' '}
                  {clock(end - 1800000).slice(0, 5)}
                </span>
                <span>
                  {clock(end - 1800000).slice(0, 5)} – {clock(end).slice(0, 5)}
                </span>
              </>
            )}
            <span>Last failure</span>
          </div>
          {visible.slice(0, limit).map((g) => {
            const results = [...g.latest, ...g.previous];
            const failed = results.find((e) => e.status === 'failed');
            return (
              <div
                key={JSON.stringify([g.service, g.handler, g.deployment])}
                className="grid grid-cols-[2fr_1fr_1fr_1fr] items-center gap-4 px-5 py-3 text-sm tabular-nums"
              >
                <div>
                  <p className="font-medium">
                    {g.service} / {g.handler}
                  </p>
                  {g.deployment && (
                    <p className="font-mono text-xs text-tertiary">
                      {g.deployment}
                    </p>
                  )}
                </div>
                {data.partial ? (
                  <span className="col-span-2 text-xs text-secondary">
                    {resultCounts(results, [
                      'failed',
                      'succeeded',
                      'cancelled',
                      'killed',
                    ])}
                  </span>
                ) : (
                  <>
                    <ResultCell rows={g.previous} />
                    <ResultCell rows={g.latest} />
                  </>
                )}
                <div>
                  {failed ? (
                    <InvocationLink id={failed.entry_id}>
                      {clock(failed.transitioned_at)} ↗
                    </InvocationLink>
                  ) : (
                    '—'
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
      {!visible.length && (
        <p className="p-5 text-sm text-secondary">
          {data.partial
            ? 'No matching completions in this sample.'
            : 'No matching retained completions in this hour.'}
        </p>
      )}
      {visible.length > limit && (
        <div className="p-3">
          <Button
            size="xs"
            variant="secondary"
            onClick={() => setLimit(limit + 12)}
          >
            Show more ({visible.length - limit})
          </Button>
        </div>
      )}
      <p className="border-t border-default bg-subtle px-5 py-3 text-xs text-muted">
        {data.partial ? (
          oldest &&
          newest && (
            <>
              Sampled completions from {clock(oldest)} to {clock(newest)} local
              time.{' '}
            </>
          )
        ) : (
          <>Both windows use local time. </>
        )}
        Only retained completions are included.
      </p>
    </section>
  );
}
