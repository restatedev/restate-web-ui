# Invocation query V2

Query-shape reference for the invocation APIs. `N` is the 250-row page limit;
`S` is the requested sample size. Bracketed clauses are request-dependent.

List, aggregate and point APIs always use VQueues.

On query engine V2, the entry reads below go to `sys_vqueue_entry_status`, of
which `sys_vqueues` is a view there: the queue is `vqueue_id` instead of `id`,
and an inbox entry's `run_at` is its `next_at`. V1 keeps `sys_vqueues`: there a
`sys_vqueue_entry_status` scan isn't pruned by stage, and on a lab with 3.1M
invocations it took 0.4–4 s where `sys_vqueues` took 3–73 ms.

Status ownership is per invocation. When an entry-status row is available,
VQueue status is authoritative. If that point lookup returns no row, retain
invocation status rather than hiding an existing invocation.

## `POST /query/v2/invocations`

| Request                                              | Candidate query                                                                                                                                            |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ID equality/list                                     | Point-read `sys_invocation` and `sys_vqueue_entry_status`                                                                                                  |
| Request requiring invocation-status filters/sort     | `sys_invocation_status [status + filters] [ORDER BY created_at/transitioned_at] LIMIT N`                                                                   |
| Entire request available from VQueues                | `[stage/status-pruned] sys_vqueues [filters] [ORDER BY created_at/transitioned_at] LIMIT N`; omitted statuses means all VQueue entries                     |
| Granular live statuses plus queue metadata filter    | `sys_vqueues WHERE id IN (SELECT id FROM sys_vqueue_meta WHERE service/scope/limit-key + counters LIMIT 100K) ... LIMIT N`                                 |
| Granular live statuses plus other invocation filters | Read at most 500 ordered IDs from `sys_invocation_status`, point-refine them through `sys_vqueue_entry_status`, and report a full candidate set as partial |

Candidate plans are named by their physical source: `sys_invocation_status`,
best-effort `sys_invocation_status`, `sys_vqueues`, or
`sys_vqueue_meta + sys_vqueues`. Each source independently reports `none`,
`partial`, or `full` after checking that its table exposes the requested
columns. The executor takes the preferred full plan; otherwise it
runs only enough partial plans to cover every requested status, then merges and
deduplicates their results during common hydration.

Full-plan preference is direct `sys_vqueues`, exact `sys_invocation_status`,
bounded `sys_vqueue_meta + sys_vqueues`, then best-effort
`sys_invocation_status`.

The metadata branch runs `COUNT(*)` over the same queue predicates with
`LIMIT 100,001` in parallel. Reaching the sentinel returns
`isPartial: true` and `partial.reason: 'vqueue-limit'`. There is no
`sys_vqueues`/`sys_invocation_status` population join.

Sampled mode puts `LIMIT S` on the candidate population before request
predicates. A `sys_vqueues` sample keeps only the requested stages, so finished
entries don't fill the sample of a live status. The service branch samples `sys_vqueues` and keeps the bounded
metadata semi-join.

| Filters                                                                                                                                          | Sorts                       |
| ------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------- |
| ID/status, target service/type/key/handler, pinned deployment, caller fields, idempotency, created/modified/completed time, scope, and limit key | none, created, transitioned |

`invocationListFields.ts` is the source of truth for API filter/sort exposure
and the physical column names per table.

Hydration point-reads `sys_invocation` and `sys_vqueue_entry_status` in
parallel and rechecks filters/status. Candidate queries return only IDs. The
hydration query that owns the requested sort applies `ORDER BY`, and its row
order is preserved while the other result is merged by ID. `created_at` is the
shared cross-source sort. `modified_at` is a filter only: ordering by it reads
every partition. `transitioned_at` requires the complete selected population to
come from VQueues, unless the server has the stage columns below; otherwise it
is rejected for invocation-owned filters.

### Next pages

With a sort in exact mode, a response that may continue carries `next`: the
sort value where it stops and the IDs already shown at that value. Sent back as
`after`, it runs the same plan with one more bound on every candidate query,
including each half of a merged plan and the entry indexes:
`<sort column> <= value` for `DESC`, `>= value` for `ASC`. The limit grows by
the number of shown IDs, which are dropped before hydration, so rows that share
one millisecond can't stall paging. An `id` filter reads no candidate query,
so its rows are bounded the same way after hydration. Breaking ties with
`entry_id` in the
`ORDER BY` instead made the Failed view 6× slower (74 → 458 ms on 2.8M
invocations).

Candidate queries also return the sort value they read. A page is the first
250 hydrated rows by those values, shown in order of their current value, and
`next` comes from the read values too. An entry that transitions between the
two reads has a newer `transitioned_at`, and paging by it would skip rows: an
`ASC` cursor would jump to now, and a `DESC` page would end at the entry's old
value. A page ends at its 250th row when hydration kept more; otherwise where the
candidate query stopped, so the next page doesn't read dropped candidates
again. In a merged plan, the cursor never passes the point where a capped half
stopped; rows the other half returned beyond it come again on the next page,
and the UI drops repeated IDs. `created_at` never changes, so pages neither
repeat nor skip rows. An entry that transitions after it was shown moves to the
top of a `DESC` list (it shows up after a refresh) or comes again at the end of
an `ASC` one. Without a sort (no stable order) or in sampled mode (the sample
moves) there is no next page, and rows without a sort value (`NULLS LAST`)
appear only on the first.

### Servers with stage columns (1.8.2)

When `sys_invocation_status` has `stage`, `effective_status`, `completed` and
`transitioned_at` (probed once per admin URL through
`information_schema.columns` and sent as the
`sys_invocation_status.stage_columns` feature), invocation-status queries use
the forms the server's entry indexes read:

| Statuses                  | Predicate                                  |
| ------------------------- | ------------------------------------------ |
| Every non-terminal status | `NOT ss.completed`                         |
| Every terminal status     | `ss.completed`                             |
| Other exact sets          | `ss.effective_status IN (...)`             |
| Granular live statuses    | Best-effort stream, `yielded` as `invoked` |

`transitioned_at` then also sorts invocation-owned filters. It reads an index
only with a status or stage condition, so the UI offers it only for views with
a status filter. The list keeps `created_at`, so picking another status doesn't
change the sort. The presets about time in a status sort by `transitioned_at`
where the index serves it (Completed by the latest finish, Held up by the longest wait), and by `created_at` in the same direction
elsewhere. Only the V2 engine reads the entry indexes, and only once they are complete.
A service's or deployment's Invocations tab stays unsorted until a status is
picked: sorting all of a service's invocations reads every one of them (about
0.3 s per million on the lab), and no index holds the pinned deployment, so
sorting those reads every entry and fetches its record. With a status, the tab
sorts by `created_at` when `/version` reports the `indexes` and
`query_engine_v2_default` features and `query_engine.stats_tables`; otherwise
every sort is a full scan, and the tab stays unsorted, as on older servers.
The tab's link to the Invocations page carries its sort, or No sorting, so the
page reads the same rows.

### VQueue entries that name their target (1.8.2)

When `sys_vqueues` has `target_service_name`, `target_handler_name`, `scope`
and `limit_key` (probed
together with the stage columns and sent as the `sys_vqueues.target_columns`
feature), a request whose statuses are all live filters service and scope on the
entries, with no metadata subquery and no queue count:

`sys_vqueues WHERE <stage/status> AND v.target_service_name IN (...) [AND v.scope = ?] [ORDER BY ...] LIMIT N`

`target_handler_name` and `limit_key` filter entries only when V2 reads
complete entry indexes, because elsewhere the server looks them up per entry;
otherwise they stay on `sys_invocation_status`. A request that reads finished
entries (no status filter, or any terminal status) keeps the plans above: V1
resolves each entry's target from its queue, so filtering finished entries is
slower than `sys_invocation_status`, and V2 is no faster.

## `POST /query/v2/invocations/summary`

Fields listed in `highlightFields` are omitted from SQL and returned as
`isIncluded` on the response-defined buckets. Every other filter is applied to
the aggregate population.

| Scenario                           | Query shape                                                                                                                                   |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| VQueue stages                      | Exact service/stage counters from `sys_vqueue_meta`                                                                                           |
| VQueue stages with service filter  | The same metadata counters with `vm.service_name IN (...)`                                                                                    |
| VQueue breakdowns                  | Independent stage-pruned inbox and finished status aggregates from `sys_vqueues`                                                              |
| VQueue, sampled scope/limit filter | Exact filtered metadata counters; sampled breakdowns use a bounded metadata-ID semi-join                                                      |
| The same on V2, scope `=` or `IN`  | Both breakdowns filter `v.scope` inside the sample, which reads only that scope's partition; exact unless the sample fills                    |
| Count-only, VQueue-compatible      | Scalar filtered `COUNT(1)` from `sys_vqueues`: entry filters for live statuses when entries name their target, else a bounded semi-join       |
| Count-only fallback                | Scalar filtered `COUNT(1)` from `sys_invocation_status`; without the stage columns, joining state only for statuses that require it           |
| Applied service or other filter    | Filtered `sys_invocation_status`, grouped by service and response-defined bucket; without the stage columns, `LEFT JOIN sys_invocation_state` |

The response keeps coarse `stageBuckets` separate from `statusBuckets`, so
exact metadata totals are not reconstructed from rounded status estimates. With
the stage columns, the status/state branch filters and groups by
`effective_status`, one bucket per status, and joins no state. Older servers use
`in_flight` for Running and group the remaining raw `invoked` population as
Ready/Yielded/Backing off, and every failed outcome as Failed. Sampled mode
limits invocation status before the join. Each service summary bucket carries the
breakdown already produced by the same query; VQueue-native service summary buckets use
Inbox/Running/Suspended/Paused/Completed metadata counters.

The page first requests `view: 'stages'`. If a returned stage has
`breakdownCanRefine`, the hook requests `view: 'breakdowns'` from this same
endpoint and merges the result. A status/state response is already coarse and
does not trigger another request. The chart always renders the response-defined
stage and status buckets with separate stage and breakdown loading states.
Batch dialogs request `view: 'count'`, which applies every filter and returns
only `total`; it does not produce or group breakdown buckets.

## `POST /query/v2/invocations/inbox`

`groupBy: 'due'` and `groupBy: 'status'` are separate query shapes.

| Grouping | Scenario                 | Query shape                                                                                                                                                                                                                     |
| -------- | ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Due      | VQueue overall           | `SELECT COUNT(*), SUM(CASE first_runnable_at <= asOf ...) FROM sys_vqueues WHERE stage = 'inbox' AND entry_kind = 'invocation'`                                                                                                 |
| Due      | VQueue selected services | Same aggregate with `v.target_service_name IN (...)` when entries name their target; otherwise `v.id IN (SELECT vm.id FROM sys_vqueue_meta vm WHERE service_name IN (...) AND num_inbox > 0 LIMIT 100000)`, reported as partial |
| Status   | VQueue overall           | Exact: aggregate the `stage = 'inbox'` scan. Sampled: aggregate `SELECT v.status ... LIMIT sampleSize`; saturation reports `isPartial: true`                                                                                    |
| Status   | VQueue selected services | Same aggregate with the same service filter as Due                                                                                                                                                                              |

Without target columns, VQueue service filtering remains bounded.
Service-filtered results then conservatively set `isPartial` and
`partial.reason: 'vqueue-limit'` without a second metadata scan.

## `POST /query/v2/invocations/finished-breakdown`

Sampled is the default mode. Time bounds are applied before `LIMIT S`.

| Scenario       | Query shape                                                                                                                                   |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| VQueue exact   | `SELECT status, COUNT(*) FROM sys_vqueues WHERE stage = 'finished' AND entry_kind = 'invocation' [AND transitioned_at range] GROUP BY status` |
| VQueue sampled | Aggregate `(SELECT status FROM sys_vqueues WHERE stage = 'finished' AND entry_kind = 'invocation' [AND transitioned_at range] LIMIT S)`       |

## `POST /query/v2/invocations/completed-timeline`

Counts completions per bucket and outcome for the Overview chart, and per
service for its By service view, in one query: `bucket` is `PT5M`, `PT1H` or
`P1D`, at most 1,000 buckets from `startTime`. Rows of the second grouping set
come back without a bucket.

| Scenario              | Query shape                                                                                                                                                                                                                                                       |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| V2 with entry indexes | `SELECT date_bin(bucket, transitioned_at, startTime), target_service_name, status, COUNT(1) FROM sys_vqueue_entry_status WHERE stage = 'finished' AND transitioned_at >= startTime GROUP BY GROUPING SETS ((date_bin(…), status), (target_service_name, status))` |

Overview sends this, `waiting` and `attention` only on query engine V2 with
entry indexes and stats tables (`readsInvocationEntryIndexes`). Other servers
keep the Overview without them. The `transitioned_at` range reads the status
transition index, so the cost follows the completions in the window, not
everything kept. The grouping sets read the rows once: the per-service counts
cost about as much as the chart alone.

## `POST /query/v2/invocations/waiting`

Due inbox entries per service, the time the longest-waiting one became due
(the later of its last move into the inbox and its next run time), and what the
scheduler says holds their queues. The due count and the blocked queues are
read in parallel; the services of the blocked queues come from point reads of
`sys_vqueue_meta` by queue id, and the reasons are grouped per service in the
browser, so no query joins the two tables. When the scheduler can't be read,
the response keeps the counts and sets `blockedIsUnavailable`.

| Scenario | Query shape                                                                                                                                                                                                                |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Due now  | `SELECT target_service_name, COUNT(1), MIN(CASE WHEN next_at > transitioned_at THEN next_at ELSE transitioned_at END) FROM sys_vqueue_entry_status WHERE stage = 'inbox' AND next_at <= asOf GROUP BY target_service_name` |
| Held by  | `SELECT id, blocked_on, num_inbox, blocked_on_json FROM sys_scheduler WHERE status = 'blocked' LIMIT 10000`, then `SELECT id, service_name FROM sys_vqueue_meta WHERE id IN (…)`                                           |

The due query reads the whole inbox: no index serves `next_at` yet.

## `POST /query/v2/invocations/attention`

Paused invocations and inbox invocations backing off after a failure, per
service and handler, for Needs attention on Overview, with the latest error of
one invocation of each of the ten biggest groups. Since 1.8.2 an entry's status
follows from its stage, so `status IN ('paused', 'backing-off')` is exactly the
paused stage plus the inbox entries backing off. Retries that a deployment
handles without the scheduler stay `running` and are not counted. Samples and
errors are best effort: when they fail, the counts come back without errors.

| Scenario           | Query shape                                                                                                                                                                                                                                |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Counts             | `SELECT service_name, handler, status, SUM(num_entries) FROM sys_service_stats WHERE status IN ('paused', 'backing-off') GROUP BY 1, 2, 3`                                                                                                 |
| Recent samples     | `SELECT target_service_name, target_handler_name, status, first_value(entry_id ORDER BY transitioned_at DESC) FROM sys_vqueue_entry_status WHERE status IN ('paused', 'backing-off') AND transitioned_at >= now - 1 hour GROUP BY 1, 2, 3` |
| Any sample         | For a group without changes in the last hour: `SELECT entry_id FROM sys_vqueue_entry_status WHERE status = ? AND target_service_name = ? AND target_handler_name = ? LIMIT 1`                                                              |
| Latest error times | `SELECT id, MAX(appended_at) FROM sys_journal_events WHERE id IN (samples) AND event_type IN ('Paused', 'TransientError') GROUP BY id`                                                                                                     |
| Latest errors      | `SELECT id, event_type, appended_at, event_json FROM sys_journal_events WHERE id IN (samples) AND event_type IN (...) AND appended_at IN (latest times)`                                                                                   |

Every read is bounded: the stats don't grow with the number of problems, the
recent samples read only the last hour of the status transition index, and a
query without `ORDER BY` stops at its first match.

The errors are read in two steps because an invocation that retried for days
can keep tens of thousands of `TransientError` events (35,000 and 9 MB for one
invocation on a 1.8.1 lab): the first step returns only times.

## Point APIs

All queries for one ID or a bounded ID list run in parallel. `IN (...)` lists are split into queries of at most 10,000 IDs (about 420 KB of SQL), so no `/query` body reaches the admin API's 2 MB limit.

| API                                | Query shape                                                                           |
| ---------------------------------- | ------------------------------------------------------------------------------------- |
| `GET /query/invocations/:id`       | `sys_invocation WHERE id = ...` `‖` `sys_vqueue_entry_status WHERE entry_id IN (...)` |
| `POST /query/invocations/statuses` | Narrow `sys_invocation WHERE id IN (...)` `‖` the same entry-status lookup            |
| `GET /query/v2/invocations/:id`    | `sys_invocation` `‖` `sys_journal` `‖` `sys_journal_events` `‖` entry status          |

## Performance rules

- Use `sys_invocation` only after IDs are known.
- Use `sys_vqueue_entry_status` for point overlays, not list population scans.
- Keep positive VQueue stage predicates on population queries.
- Read `sys_vqueue_meta` counters directly for VQueue summaries.
- Add metadata/status/state joins only when the requested fields require them.
- In sampled list branches, put `LIMIT S` on the population before user
  filtering, sorting, and joins.
