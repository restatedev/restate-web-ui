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

| Request                                              | Candidate query                                                                                                                                                                                 |
| ---------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ID equality/list                                     | Point-read `sys_invocation` and `sys_vqueue_entry_status`; with Backoffs, a first `sys_vqueue_entry_status` point read drops the IDs that don't match                                           |
| Request requiring invocation-status filters/sort     | `sys_invocation_status [status + filters] [ORDER BY created_at/transitioned_at] LIMIT N`                                                                                                        |
| Entire request available from VQueues                | `[stage/status-pruned] sys_vqueues [filters] [ORDER BY created_at/transitioned_at] LIMIT N`; omitted statuses means all VQueue entries                                                          |
| Granular live statuses plus queue metadata filter    | `sys_vqueues WHERE id IN (SELECT id FROM sys_vqueue_meta WHERE service/scope/limit-key + counters LIMIT 100K) ... LIMIT N`                                                                      |
| Backoffs plus filters only invocation status has     | `sys_vqueues [stage/status] [entry filters] AND entry_id IN (SELECT id FROM sys_invocation_status WHERE <those filters> [AND status IN (<stored statuses>)] LIMIT 100K) ... LIMIT N`            |
| Granular live statuses plus other invocation filters | With stage columns, `sys_invocation_status WHERE effective_status IN (...)`. Without them, the semi-join above for the live statuses, merged with `sys_invocation_status` for the finished ones |

Candidate plans are named by their physical source: `sys_invocation_status`,
`sys_vqueues`, or `sys_vqueue_meta + sys_vqueues`. Each source independently reports `none`,
`partial`, or `full` after checking that its table exposes the requested
columns. The executor takes the preferred full plan; otherwise it
runs only enough partial plans to cover every requested status, then merges and
deduplicates their results during common hydration.

Full-plan preference is direct `sys_vqueues`, exact `sys_invocation_status`,
bounded `sys_vqueue_meta + sys_vqueues`, then `sys_vqueues` with the bounded
`sys_invocation_status` semi-join. When no full plan and no set of partial
plans covers the request, `fallbackPlan` runs: with stage columns it matches
`effective_status` in one pass over `sys_invocation_status`. Without them it
reads at most 500 ordered IDs, point-refines them through
`sys_vqueue_entry_status` and reports a full candidate set as partial. Only
Workflow runs with an ID, scope or state filter need that, and batch actions
whose semi-join reaches its bound, because it can page through every
candidate. Backoffs isn't on invocation status, so a Backoffs filter with a
handler, key or type filter and finished statuses stops with an error there
instead. Don't use it for a list: the newest 500 invocations of a handler can
all be finished, so "Held up" showed none of 20,000 matches on 1.8.1.

`POST /query/workflows` is the same list narrowed to run handlers. Its Workflow
ID, scope and state filters go in as an `InvocationStatusSource`, which keeps
only the two `sys_invocation_status` plans. With a state filter those read
`FROM (SELECT service_name, service_key, scope FROM state WHERE …) st JOIN
sys_invocation_status ss`. State comes first on purpose: with 900k runs and
8 tabs open, the shapes that keep the runs in memory ran out of it on V2, and
this one answered 16 tabs.

A status that only VQueue entries know (Running, Backing off, Ready, Yielded,
without stage indexes) is requested without the handler filter, so the plan
reads the entries instead of best-effort candidates, and other handlers are
dropped from the page. With an ID, scope or state filter older servers use the
best-effort fallback:
`/query/workflows` then reads up to 5 pages until one has a run.
If the queue lookup exceeds 100,000 queues, Workflows retries from the same
cursor using invocation status and checks the matched entries by ID.
When the server explicitly reports `vqueues: false`, Workflows starts with
invocation status and checks the live status in `sys_invocation` by ID.
The list leaves out runs that no longer match the selected status.

The metadata branch runs `COUNT(*)` over the same queue predicates with
`LIMIT 100,001` in parallel. Reaching the sentinel returns
`isPartial: true` and `partial.reason: 'vqueue-limit'`. The only
`sys_vqueues`/`sys_invocation_status` population join is the bounded semi-join
for Backoffs below.

Sampled mode puts `LIMIT S` on the candidate population before request
predicates. A `sys_vqueues` sample keeps only the requested stages, so finished
entries don't fill the sample of a live status. The service branch samples `sys_vqueues` and keeps the bounded
metadata semi-join.

Restate 1.8.1 stalls every query on the server, until the client disconnects,
while a `LIMIT` sample of `sys_vqueues` feeds an `IN` semi-join. Exact
semi-joins, a `LIMIT` inside the `IN` and an outer `LIMIT` are fine, and 1.8.2
answers every shape. So when entries have no target columns,
`semiJoinReadMode` reads them exactly whenever a query has a semi-join. For the
metadata semi-join that is the list's metadata branch, the count and the summary
breakdowns.
Each keeps the 100,000-queue bound (the list and the count also run the
sentinel), the response says `mode: 'exact'` without `sample`, and the read
scans the whole stage instead of `LIMIT S` rows.

| Filters                                                                                                                                                    | Sorts                       |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- |
| ID/status, target service/type/key/handler, pinned deployment, caller fields, idempotency, created/modified/completed time, scope, limit key, and backoffs | none, created, transitioned |

`invocationListFields.ts` is the source of truth for API filter/sort exposure
and the physical column names per table.

V1 fills `sys_vqueues.deployment` only when an entry leaves the running stage,
so a running call in its first attempt has NULL there. An exact read of the
running stage therefore filters `sys_vqueue_entry_status`, in one query: a call
can move to another deployment between two. V1 can't skip the finished entries of
that table, so for "deployment is X" a partial scan reads `sys_vqueues` instead.
`queryEntryFilterClauses` selects the first attempts (at most 5,000), looks them
up by ID in `sys_vqueue_entry_status`, and adds the matches:
`(v.deployment IN (…) OR (v.deployment IS NULL AND v.entry_id IN (…)))`. The
drained deployments query reads `sys_vqueue_entry_status` too.

Backoffs (`num_errors`) counts how often an entry went back to the inbox after
a transient error, the invocation page's Backoffs plus a backoff in progress.
Retries the invoker makes in place, under the 2 s yield threshold, aren't
counted. Only VQueue entries have it, so it takes a number and the list reads
`sys_vqueues` (V1) or `sys_vqueue_entry_status` (V2): pinned to the stages of
the picked statuses, every stage without a status. On a lab with 188k entries,
Running with backoffs took 37 ms on V2, and every stage sorted by `created_at`
155 ms.

Filters only `sys_invocation_status` has (key, service type, idempotency key,
caller, modified or completed time, and the handler where entries can't filter
it) then match through
`v.entry_id IN (SELECT ss.id FROM sys_invocation_status ss WHERE ... LIMIT 100000)`.
A parallel `COUNT(1)` over the same predicates with `LIMIT 100,001` marks the
list, the count and the summary partial (`partial.reason: 'candidate-limit'`)
when the bound is reached, as unselective filters such as Ingress callers do.
Sampled requests are partial anyway and skip it.
The subquery also repeats the queue attributes both tables have (service,
scope, limit key, VQueue), so Backoffs with a service and a handler reads only
that service's invocations. Backoffs with only filters queue metadata has keeps
the metadata semi-join. When every picked status is live, the subquery and its
count also match the stored status (`ss.status IN ('invoked')` for Running and
Backing off, `ss.status <> 'completed'` when Yielded is picked, which has no
stored status), so other invocations don't use up the bound. An invocation ID skips the population read,
so one point read of `sys_vqueue_entry_status` for those IDs checks Backoffs,
and the list, the count, the summary and batch actions get only the IDs that
match (`withIdsMatchingEntryFilters`). On 1.8.1, whose entries lack the target
columns, a `LIMIT` sample of entries combined with a semi-join stalls every
query on the server until the client disconnects, so there a partial list, count
or summary reads the entries of the picked stages in full and samples inside the
subquery instead:
`FROM (SELECT id, … FROM sys_invocation_status LIMIT S) ss`
(`invocationStatusSampleSize`). A scope, or a key with no scope, narrows
`sys_invocation_status` to one partition, so there nothing is sampled
(`invocationStatusSemiJoinMode`): a sample of all partitions can miss the object. On labs with 216k and 274k invocations, the list, count and summary took
46–80 ms at the median, and counts matched a join wherever the result wasn't
partial.

Hydration point-reads `sys_invocation` and `sys_vqueue_entry_status` in
parallel and rechecks filters/status. Candidate queries return only IDs. The
hydration query that owns the requested sort applies `ORDER BY`, and its row
order is preserved while the other result is merged by ID. `created_at` is the
shared cross-source sort. `modified_at` is a filter only: ordering by it reads
every partition. `transitioned_at` requires the complete selected population to
come from VQueues, unless the server has the stage columns below; otherwise it
is rejected for invocation-owned filters.

"Is not" and "does not contain" keep invocations without a value: SQL drops
NULL from `!=`, `NOT IN` and `NOT LIKE`, so `filterToSql` adds
`OR <column> IS NULL` unless every invocation has the field.

### Bulk actions

Batch actions with an ID filter hydrate the IDs and recheck all predicates.
On servers without stage columns, the count for an ID and status filter
uses the same lookup so it can see live VQueue statuses such as Yielded.
Retry now counts the selected IDs in groups of at most 250 and rechecks
Backing off before sending each group. An empty group sends no admin request.

Restart as new reads newest first. Each next page is bounded by the previous
page’s oldest creation time. Only replacements of originals at that boundary
can tie it, so the cursor excludes those replacement IDs too. Replacements
of newer originals fall outside the time bound. Other bulk actions continue
to read oldest first.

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
an `ASC` one. Without a sort (no stable order) or for a sampled request (the
sample moves, and `after` needs exact mode even when the page was read
exactly) there is no next page, and rows without a sort value (`NULLS LAST`)
appear only on the first.

### Servers with stage columns (1.8.2)

When `sys_invocation_status` has `stage`, `effective_status`, `completed` and
`transitioned_at` (probed once per admin URL through
`information_schema.columns` and sent as the
`sys_invocation_status.stage_columns` feature), invocation-status queries use
the forms the server's entry indexes read:

| Statuses                  | Predicate                      |
| ------------------------- | ------------------------------ |
| Every non-terminal status | `NOT ss.completed`             |
| Every terminal status     | `ss.completed`                 |
| Other exact sets          | `ss.effective_status IN (...)` |

On V2 with complete entry indexes, `effective_status` resolves every status,
live ones included, so a status set that `sys_vqueues` can't serve with the
request's filters (Running and Succeeded in one service, say, or a live status
with `idempotency_key`) reads `sys_invocation_status WHERE effective_status IN
(...)` once, instead of the queue metadata subquery with its queue count.
Elsewhere the metadata subquery is faster (70-290 ms against 440-690 ms at
1.57M invocations), so that scan is only the fallback.

V2 finds the newest rows by walking an index in sort order and fetches each
record to check a filter the index lacks. An idempotency key or caller ID
matches few rows, so that walk reads the whole index: 5–11 s at 1.57M
invocations. For these two filters the list sorts by `CAST(<sort> AS BIGINT)`,
which V2 answers with a table scan in about 0.3 s. Filters that match many rows
keep the index, and so do live statuses, whose index range is short (90 ms
against 408 ms).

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

### Last error kind

Rows of a list page that are backing off or paused and have no error code from
`sys_invocation` also get the error code and related command index and type of
their last error, for the error chip. Only the rows of the page are read, and a failed read
leaves them without a kind:

`SELECT id, last_value(<error code>), last_value(<related command index>), last_value(<related command type>) FROM sys_journal_events WHERE id IN (...) AND event_type IN ('TransientError', 'Paused') GROUP BY id`, taking a `Paused` event's `last_failure`.

## `POST /query/v2/invocations/summary`

Fields listed in `highlightFields` are omitted from SQL and returned as
`isIncluded` on the response-defined buckets. Every other filter is applied to
the aggregate population.

| Scenario                           | Query shape                                                                                                                                   |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| VQueue stages                      | Exact service/stage counters from `sys_vqueue_meta`                                                                                           |
| VQueue stages with service filter  | The same metadata counters with `vm.service_name IN (...)`                                                                                    |
| VQueue breakdowns                  | Independent stage-pruned inbox and finished status aggregates from `sys_vqueues`                                                              |
| VQueue, sampled scope/limit filter | Exact filtered metadata counters; breakdowns use a bounded metadata-ID semi-join, sampled only when entries have target columns (else exact)  |
| The same on V2, scope `=` or `IN`  | Both breakdowns filter `v.scope` inside the sample, which reads only that scope's partition; exact unless the sample fills                    |
| Count-only, VQueue-compatible      | Scalar filtered `COUNT(1)` from `sys_vqueues`: entry filters for live statuses when entries name their target, else a metadata semi-join      |
| Count-only fallback                | Scalar filtered `COUNT(1)` from `sys_invocation_status`; without the stage columns, joining state only for statuses that require it           |
| Applied service or other filter    | Filtered `sys_invocation_status`, grouped by service and response-defined bucket; without the stage columns, `LEFT JOIN sys_invocation_state` |
| Filter only entries have           | Entries grouped by stage, status and service, pinned to picked statuses or live stages; sampled reads `LIMIT S` entries before the filter     |

The last row runs only when no row above covers the filters, as with Backoffs,
which only VQueue entries have. Filters only invocation status has go through
the bounded semi-join described for the list. Where entries lack the target
columns (1.8.1), they don't name their service, and joining `sys_vqueue_meta`
for it is unbounded (one production server had 101M queues). The summary then
returns no service buckets and sets `isPartial`, so the rail shows service
counts as unknown instead of 0; stage counts stay exact, and with a service
filter the rail takes them from its request that applies the filter.

The count's metadata semi-join is unbounded for exact requests. A sampled
request samples entries that have target columns; otherwise it reads them
exactly with the 100,000-queue bound and the sentinel.

The response keeps coarse `stageBuckets` separate from `statusBuckets`, so
exact metadata totals are not reconstructed from rounded status estimates. With
the stage columns, the status/state branch filters and groups by
`effective_status`, one bucket per status, and joins no state. Older servers use
`in_flight` for Running and group the remaining raw `invoked` population as
Ready/Yielded/Backing off, and split finished failures into Killed, Cancelled
and Failed by `completion_failure`, as the status filter does. Sampled mode
limits invocation status before the join. Each service summary bucket carries the
breakdown already produced by the same query; VQueue-native service summary buckets use
Inbox/Running/Suspended/Paused/Completed metadata counters.

The page first requests `view: 'stages'`. If a returned stage has
`breakdownCanRefine`, the hook requests `view: 'breakdowns'` from this same
endpoint and merges the result. A status/state response is already coarse and
does not trigger another request. The chart always renders the response-defined
stage and status buckets with separate stage and breakdown loading states.
Batch dialogs request `view: 'count'`, which applies every filter and returns
only `total`; it does not produce or group breakdown buckets. Entries are
counted with `entry_kind = 'invocation'`, because batch actions skip state
mutations.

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

Due inbox entries per service, how many became due in the last hour, the time
the longest-waiting one became due (the later of its last move into the inbox
and its next run time), what the scheduler says holds their queues and, for
queues waiting for a lock held 5 minutes or more, which invocations hold it. The due count and
the blocked queues are read in parallel; the services of the blocked queues come
from point reads of `sys_vqueue_meta` by queue id, and the reasons are grouped
per service in the browser, so no query joins the two tables. When the scheduler
can't be read, the response keeps the counts and sets `blockedIsUnavailable`;
when only the lock holders can't be read, it sets `holdersIsUnavailable`.

| Scenario     | Query shape                                                                                                                                                                                                                                                                            |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Due now      | `SELECT target_service_name, COUNT(1), SUM(CASE WHEN <due at> >= asOf - 1 hour THEN 1 ELSE 0 END), MIN(CASE WHEN next_at > transitioned_at THEN next_at ELSE transitioned_at END) FROM sys_vqueue_entry_status WHERE stage = 'inbox' AND next_at <= asOf GROUP BY target_service_name` |
| Held by      | `SELECT id, blocked_on, num_inbox, blocked_on_json FROM sys_scheduler WHERE status = 'blocked' LIMIT 10000`, then `SELECT id, service_name FROM sys_vqueue_meta WHERE id IN (…)`                                                                                                       |
| Lock holders | For queues blocked on a lock: `SELECT scope, lock_name, acquired_at, acquired_by FROM sys_locks WHERE lock_name IN (…)`, then `SELECT entry_id, target_service_name, target_handler_name, status FROM sys_vqueue_entry_status WHERE entry_id IN (holders)`                             |

The due query reads the whole inbox: no index serves `next_at` yet. `sys_locks`
holds only the locks held right now, and the holders are point reads. Locks
acquired less than 5 minutes before `asOf` are dropped before those reads, so a
handler whose locks are usually held for a moment doesn't count every waiter
when one of its locks gets stuck.

## `POST /query/v2/invocations/attention`

The invocations that the Problems card on Overview lists, per service and handler:
paused, backing off in the inbox, running again after failed attempts, running
for 15 minutes or more without errors, failing more often than usual in the
last hour, and pinned to a deployment that is no longer registered (one group
per service and deployment). Each group says how many joined it in the last hour
and when the oldest was created, or for paused groups when the first one paused,
and up to ten groups carry the latest error of one of their invocations, the
newest groups first. The sample is the latest invocation of the last hour, or
for a group without one the smallest id, which keeps the same sample, and so the
same row, from one refresh to the next. Since 1.8.2 an
entry's status follows from its stage, so `status IN ('paused', 'backing-off')`
is exactly the paused stage plus the inbox entries backing off. Retries that a
deployment handles without the scheduler stay `running` with no errors counted.

| Scenario           | Query shape                                                                                                                                                                                                                                                   |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Problems           | `SELECT target_service_name, target_handler_name, status, COUNT(1), MIN(created_at), MIN(entry_id), SUM(CASE WHEN created_at >= now - 1 hour …) FROM sys_vqueue_entry_status WHERE status IN ('paused', 'backing-off') GROUP BY 1, 2, 3`                      |
| Paused since       | `SELECT target_service_name, target_handler_name, MIN(transitioned_at) FROM sys_vqueue_entry_status WHERE status = 'paused' GROUP BY 1, 2`                                                                                                                    |
| Recent samples     | `SELECT target_service_name, target_handler_name, status, COUNT(1), first_value(entry_id ORDER BY transitioned_at DESC) FROM sys_vqueue_entry_status WHERE status IN ('paused', 'backing-off') AND transitioned_at >= now - 1 hour GROUP BY 1, 2, 3`          |
| Running            | `SELECT target_service_name, target_handler_name, <counts, oldest and a sample of retried entries>, <counts and oldest of the other entries running since 15 minutes or more> FROM sys_vqueue_entry_status WHERE stage = 'running' GROUP BY 1, 2`             |
| Recent completions | `SELECT target_service_name, target_handler_name, status, COUNT(1), first_value(entry_id ORDER BY transitioned_at DESC) FROM sys_vqueue_entry_status WHERE stage = 'finished' AND transitioned_at >= now - 1 hour GROUP BY 1, 2, 3`                           |
| Kept completions   | `SELECT service_name, handler, status, SUM(num_entries) FROM sys_service_stats WHERE stage = 'finished' GROUP BY 1, 2, 3`                                                                                                                                     |
| Pinned deployments | `SELECT deployment_id, service_name, status, SUM(num_entries) FROM sys_deployment_stats WHERE stage IN ('inbox', 'running', 'suspended', 'paused') GROUP BY 1, 2, 3`, and `GET /deployments`                                                                  |
| Pinned problems    | Only when deleted deployments hold paused or backing-off invocations: `SELECT target_service_name, target_handler_name, status, COUNT(1) FROM sys_vqueue_entry_status WHERE status IN ('paused', 'backing-off') AND deployment IN (deleted) GROUP BY 1, 2, 3` |
| Latest error times | `SELECT id, MAX(appended_at) FROM sys_journal_events WHERE id IN (samples) AND event_type IN ('Paused', 'TransientError') GROUP BY id`                                                                                                                        |
| Latest errors      | `SELECT id, event_type, appended_at, event_json FROM sys_journal_events WHERE id IN (samples) AND event_type IN (...) AND appended_at IN (latest times)`                                                                                                      |
| Failures           | `SELECT id, completion_failure, completion_failure_code, completed_at FROM sys_invocation_status WHERE id IN (failed samples)`                                                                                                                                |

Every read is bounded by what it reports, not by everything kept: the problems
read the status-and-creation index of the paused and backing-off entries only,
the recent reads take the last hour of the status transition index, so their
cost follows the last hour's traffic (about 20 ms for 9,000 completions on a
lab), the running read takes the running stage, and the stats don't grow with
the history. Adding
`created_at` to a `transitioned_at` range read would make it scan the table: the
transition index doesn't hold it, which is why the problems and the recent
samples are two reads. For the same reason the time the first invocation paused
is its own read: with `transitioned_at` the problems read scans the table
instead of the `entry_by_status_created` index (checked on a lab with
`EXPLAIN ANALYZE`), while the paused-only read uses `entry_by_status_transitioned`.

A running entry counts as retried when `num_errors > 0` and it never suspended
or paused. The error counters never reset, so without that an invocation that
failed once before it suspended would count as retrying on every later run.
Retried entries don't count as running long.

A handler is failing more than usual when it failed at least 5 times in the last
hour and its failure rate is at least 3 times its rate over the earlier kept
completions and 2 points above it; with fewer than 20 earlier completions to
compare with, a rate of 10 % is enough.

Paused and backing-off invocations pinned to a deleted deployment are taken out
of their handler's group, so each one is counted once, in the deleted-deployment
row. The deployment stats have no handler column, so a second read counts them
per handler, and only when those stats show some. It scans the paused and
backing-off entries (about 100 ms for 19,000 of them on a lab), because the
status index doesn't hold the deployment; adding `deployment` to the problems
read would make every refresh scan the same way. Running invocations on a
deleted deployment can still show as running long or retrying while their
current attempt lasts.

The running, failure and deployment checks are best effort: when one fails,
the others come back and `unavailable` names it. Samples and errors are best
effort too.

The errors are read in two steps because an invocation that retried for days
can keep tens of thousands of `TransientError` events (35,000 and 9 MB for one
invocation on a 1.8.1 lab): the first step returns only times.

## Point APIs

All queries for one ID or a bounded ID list run in parallel. `IN (...)` lists are split into queries of at most 1,000 IDs: 1.8.2 plans long lists in quadratic time, so 8,000 IDs in one query took 0.8 s on V1 and 2.8–4.8 s on V2, and split 0.1–0.3 s.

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
- Never feed a `LIMIT` sample of `sys_vqueues` into an `IN` semi-join when
  entries have no target columns (1.8.1 stalls); read exactly there.
