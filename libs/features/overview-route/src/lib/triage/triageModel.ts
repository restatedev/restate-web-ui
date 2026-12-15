import type { components } from '@restate/data-access-admin-api-spec';

type Schemas = components['schemas'];
export type Stat = Schemas['TriageStat'];
export type Entry = Schemas['TriageEntry'];
export type Queue = Schemas['TriageQueue'];
export type Result = Schemas['TriageResult'];
export type Snapshot = Schemas['TriageResponse'];
export type Watch = { title: string; selectedAt: number; entries: Entry[] };
export type Pin = {
  id: string;
  service: string;
  total: number;
  paused: number;
  retrying: number;
};
type Issue = {
  id: string;
  service: string;
  count: number;
} & (
  | { kind: 'paused' | 'backing-off'; handler: string }
  | { kind: 'missing'; pin: Pin }
  | { kind: 'queue'; queue: Queue }
);
export type { Issue };

export function summarize(stats: Stat[]) {
  const totals = {
    retained: 0,
    open: 0,
    paused: 0,
    retrying: 0,
    scheduled: 0,
    inbox: 0,
  };
  for (const row of stats) {
    const n = Number(row.num_entries);
    totals.retained += n;
    if (row.stage !== 'finished') totals.open += n;
    if (row.stage === 'inbox') totals.inbox += n;
    if (row.status === 'scheduled') totals.scheduled += n;
    if (row.status === 'paused') totals.paused += n;
    if (row.status === 'backing-off') totals.retrying += n;
  }
  return totals;
}

export function canInspect(snapshot: Snapshot | undefined, fresh: boolean) {
  return Boolean(
    fresh &&
    snapshot?.stats &&
    !snapshot.partial &&
    summarize(snapshot.stats).retained <= 10000,
  );
}

export function groupPins(rows: Stat[]) {
  const byId = new Map<string, Pin>();
  for (const row of rows) {
    const id = row.deployment_id;
    if (!id) continue;
    const key = JSON.stringify([row.service_name, id]);
    const pin = byId.get(key) ?? {
      id,
      service: row.service_name,
      total: 0,
      paused: 0,
      retrying: 0,
    };
    pin.total += Number(row.num_entries);
    if (row.status === 'paused') pin.paused += Number(row.num_entries);
    if (row.status === 'backing-off') pin.retrying += Number(row.num_entries);
    byId.set(key, pin);
  }
  return [...byId.values()].sort((a, b) => b.total - a.total);
}

export function getIssues(
  stats: Stat[],
  pins: Pin[],
  registered: ReadonlyMap<string, unknown> | undefined,
  queues: Queue[],
) {
  const issues: Issue[] = [];
  for (const queue of queues) {
    issues.push({
      kind: 'queue',
      id: queue.id,
      service: queue.service,
      count: queue.due.length,
      queue,
    });
  }
  if (registered) {
    for (const pin of pins) {
      if (!registered.has(pin.id))
        issues.push({
          kind: 'missing',
          id: JSON.stringify([pin.service, pin.id]),
          service: pin.service,
          count: pin.total,
          pin,
        });
    }
  }
  const handlers = new Map<string, Issue>();
  for (const row of stats) {
    if (
      !row.handler ||
      !row.num_entries ||
      (row.status !== 'paused' && row.status !== 'backing-off')
    )
      continue;
    const id = JSON.stringify([row.service_name, row.handler, row.status]);
    const issue: Issue = handlers.get(id) ?? {
      id,
      kind: row.status,
      handler: row.handler,
      service: row.service_name,
      count: 0,
    };
    issue.count += Number(row.num_entries);
    handlers.set(id, issue);
  }
  issues.push(...handlers.values());
  function priority(item: Issue) {
    if (item.kind === 'queue') return item.queue.blockedOn ? 0 : 3;
    if (item.kind === 'missing') return 1;
    return item.kind === 'paused' ? 2 : 4;
  }
  return issues.sort(
    (a, b) =>
      priority(a) - priority(b) ||
      b.count - a.count ||
      a.id.localeCompare(b.id),
  );
}

export function titleFor(issue: Issue) {
  if (issue.kind === 'missing') return issue.service;
  if (issue.kind === 'queue')
    return [issue.service, issue.queue.key].filter(Boolean).join(' / ');
  return issue.service + ' / ' + issue.handler;
}

export function matchWatch(entries: Entry[], current: Entry[]) {
  return entries.map((original) => {
    const row = current.find((c) => c.entry_id === original.entry_id);
    const same =
      row &&
      original.canonical_id &&
      original.canonical_id === row.canonical_id;
    return {
      original,
      entry: same ? row : undefined,
      status: same ? row.status : 'unknown',
    };
  });
}

export function compareWindows(rows: Result[], end: number) {
  const groups = new Map<
    string,
    { service: string; handler: string; previous: Result[]; latest: Result[] }
  >();
  for (const row of rows) {
    const time = Date.parse(row.transitioned_at);
    if (!(time >= end - 3600000 && time < end)) continue;
    const service = row.target_service_name;
    const handler = row.target_handler_name;
    const key = JSON.stringify([service, handler]);
    const group = groups.get(key) ?? {
      service,
      handler,
      previous: [] as Result[],
      latest: [] as Result[],
    };
    (time < end - 1800000 ? group.previous : group.latest).push(row);
    groups.set(key, group);
  }
  return [...groups.values()].sort(
    (a, b) =>
      count(b.latest, 'failed') - count(a.latest, 'failed') ||
      b.latest.length - a.latest.length,
  );
}

export function count(rows: { status: string }[], status: string) {
  return rows.filter((r) => r.status === status).length;
}

export function clock(time: number | string) {
  return new Date(time).toLocaleTimeString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}
export function number(n: number) {
  return n.toLocaleString();
}
