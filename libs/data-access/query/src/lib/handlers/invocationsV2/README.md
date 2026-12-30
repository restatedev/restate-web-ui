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

A key with a scope, or with no scope, names one object, so nothing is sampled
for it (`resolveInvocationModeV2`): a sample can miss the object, while the exact
read of `sys_invocation_status` opens one partition. On 1.8.2 with 200k
invocations it read the object's 40 rows in 1 ms, and the 1M sample all 200k in
37 ms. A key alone can be in any scope and is still sampled. So is an object
filtered by Backoffs or stage: only the entries have those, and finding one
object there reads all of them.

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

| Filters                                                                                                                                             | Sorts                       |
| --------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- |
| ID/status, target service/type/key/handler, deployment, caller fields, idempotency, created/modified/completed time, scope, limit key, and backoffs | none, created, transitioned |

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

A waiting call has no deployment, only the one it asked for. Since 1.8.3 the
entry tables have it as `affinity_deployment`, never together with `deployment`,
so the deployment filter and the drained query read `COALESCE(deployment,
affinity_deployment)`, and `sys_invocation` and `sys_invocation_status` the same
with their columns. `sys_deployment_stats` counts both, so without this a list
has fewer rows than its counter. Calls that waited while a server that already
had affinity was upgraded have no `affinity_deployment`, so
`listDrainedDeployments` still looks up the calls whose entry names no
deployment, at most 5,000, by ID in `sys_invocation_status`. A join would read
the whole history on V1: 3 s instead of 40 ms on 3.1M calls. With more of them
the dialogs that delete several deployments scan the history once
(`checkAllWaitingInvocations`, 4 s), because a deleted deployment leaves the
calls that need it retrying forever.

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
(`invocationStatusSemiJoinMode`). On labs with 216k and 274k invocations, the list, count and summary took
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
sample moves, and `after` needs exact mode even when the page was read exactly)
there is no next page. A sampled request for one object counts as exact and has
one, unless it needs the entries (see above). Rows without a sort value
(`NULLS LAST`) appear only on the first.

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
| One scope, `usesScopeStats`        | `sys_scope_stats WHERE scope = ? [AND service_name/handler]`, summed by service, handler, stage and status: exact, one partition              |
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

`scope` narrows the status breakdown of selected services, for the Overview of
one scope. It reads `sys_scope_stats` with `usesScopeStats`, that is where the
server has it (`query_engine.stats_tables`) and `FEATURE_SCOPE_SWITCHER` is on;
otherwise it adds `v.scope = ?` next to the
service filter, or `vm.scope = ?` inside the metadata subquery. Without
`serviceNames`, or with `groupBy: 'due'`, the request is rejected.

Without target columns, VQueue service filtering remains bounded.
Service-filtered results then conservatively set `isPartial` and
`partial.reason: 'vqueue-limit'` without a second metadata scan.

## `POST /query/v2/invocations/finished-breakdown`

Sampled is the default mode. Time bounds are applied before `LIMIT S`.

| Scenario       | Query shape                                                                                                                                   |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| VQueue exact   | `SELECT status, COUNT(*) FROM sys_vqueues WHERE stage = 'finished' AND entry_kind = 'invocation' [AND transitioned_at range] GROUP BY status` |
| VQueue sampled | Aggregate `(SELECT status FROM sys_vqueues WHERE stage = 'finished' AND entry_kind = 'invocation' [AND transitioned_at range] LIMIT S)`       |

With `scope`, both shapes add `scope = ?` when entries name their target.
Otherwise they add `id IN (SELECT id FROM sys_vqueue_meta WHERE scope = ? AND
num_finished > 0 LIMIT 100000)`, read exactly and reported as partial.

## `GET /query/scopes`

The 1,000 scopes with the most invocations that aren't completed, for the scope
switcher. `hasMore` tells that there are others.

| Server                 | Query shape                                                                                                                 |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| With `sys_scope_stats` | `SELECT scope, SUM(live entries) FROM sys_scope_stats WHERE kind = 'invocation' GROUP BY scope ORDER BY 2 DESC LIMIT 1001`  |
| Without                | `SELECT scope, SUM(live counters) FROM sys_vqueue_meta WHERE scope IS NOT NULL GROUP BY scope ...`, which reads every queue |

The second one is a full scan of the queue metadata, so the menu asks for it only
when it opens and keeps the answer for 30 seconds.

## Overview checks

The new Overview requires V2, entry indexes and stats tables. `attention`,
`waiting` and `completed-timeline` take no part in each other's results and
refresh while the page is visible, ten times the duration of the last read apart
and at least 10 seconds. After a failed check the next read comes a minute later; a failed chart is read
again after five. Every read is limited by an index, a stats table or a cap, so
the size of the retained history does not decide its cost.

Independent SQL reads can observe slightly different states. Retention and
purges affect every completion count.

## `POST /query/v2/invocations/completed-timeline`

The chart and service totals come from one query over
`sys_vqueue_entry_status` with `stage = 'finished' AND entry_kind = 'invocation'`
and `transitioned_at >= startTime AND transitioned_at < endTime`. It groups by
`GROUPING SETS ((date_bin(bucket, transitioned_at, startTime), status), (target_service_name, status))`.
The second grouping set has no bucket. The API accepts `PT5M`, `PT1H` and
`P1D` with at most 1,000 buckets. Overview requests 12 five-minute or 24 hourly
buckets, ending with the current one. When `attention` had to read less than an
hour of completions, the chart loads only after a click.

## `POST /query/v2/invocations/waiting`

Reads `sys_scheduler WHERE status = 'blocked' LIMIT 10001`. Only the first
10,000 queue IDs are used. An extra row sets `blockedIsPartial`. A scheduler
error sets `blockedIsUnavailable` and still returns service totals.

The due query scans the inbox once, filtering `sys_vqueue_entry_status` by
`stage = 'inbox' AND status IN ('new', 'scheduled', 'ready', 'yielded') AND entry_kind = 'invocation' AND next_at <= asOf`,
where `asOf` is the time of the request. Backing-off entries belong to
`attention`. It groups by service and the queue ID when that ID is in the
scheduler result. Other due entries are grouped per service with an unknown
reason. Each group's age uses the later of `next_at` and `transitioned_at`.
Scheduled entries in the same queue do not contribute until due.

For queues blocked on a lock, read `sys_locks` by lock name and match the
scope and name together. Look up the resulting `acquired_by` invocation IDs
in `sys_vqueue_entry_status`, requiring `has_lock = TRUE`. A lock released
between the reads has no holder. Only a failed read sets `holdersIsUnavailable`.

## `POST /query/v2/invocations/attention`

Returns what fails, retries, runs and completes per handler, with the errors
behind it. The Overview merges this with `waiting` into one row per cause
(`getProblems` in `@restate/features-overview-route`).

| Check         | Query shape                                                                                                                                                                        |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `problems`    | `sys_vqueue_entry_status WHERE status IN ('paused', 'backing-off') AND entry_kind = 'invocation' GROUP BY service, handler, status, bucket`                                        |
| `retries`     | `sys_invocation_state WHERE retry_count >= 5 AND last_failure IS NOT NULL LIMIT 1000` `→` `sys_vqueue_entry_status WHERE entry_id IN (...) AND stage = 'running'`                  |
| `running`     | `sys_vqueue_entry_status WHERE stage = 'running' AND entry_kind = 'invocation' GROUP BY service, handler`, with the number per age of the current attempt                          |
| `stats`       | `sys_service_stats WHERE kind = 'invocation' GROUP BY service_name, handler, status`                                                                                               |
| `completions` | `sys_vqueue_entry_status WHERE stage = 'finished' AND entry_kind = 'invocation' AND transitioned_at >= ... AND transitioned_at < asOf GROUP BY service, handler, status, bucket`   |
| `deployments` | `sys_deployment_stats GROUP BY deployment_id, service_name, status` `‖` `GET /deployments`                                                                                         |
| `errors`      | First and last event time by ID and failing command in `sys_journal_events` `→` the events at those times by ID; for failed completions, `sys_invocation_status WHERE id IN (...)` |

- `bucket` is the last character of the entry ID modulo 16. Each bucket returns
  its count and its latest entry ID, so one scan gives exact counts and up to 16
  spread-out examples per handler. At most 400 examples are read, taken from the
  groups in turn.
- Example errors are grouped by their first line without IDs and numbers
  (`errorCauses.ts`). Their counts are counts of examples, not of invocations.
- Selecting `transitioned_at` without `created_at` or `deployment` lets the
  status transition index serve the `problems` read. For a backing-off
  invocation it is the time of the latest retry, so the start of the problem
  comes from the first event of the command that failed last. Errors of other
  commands belong to steps that later succeeded. The journal position can't tell
  them apart, because it also moves when a parallel step completes. It is used
  only for errors that name no command.
- Retries shorter than the yield threshold (2 seconds by default) stay in the
  invoker. They keep their concurrency slot and never reach `backing-off`, so
  they are read from `sys_invocation_state`. A healthy attempt after
  earlier failures has no `last_failure` and is left out. At the limit, `retries`
  sets `countIsPartial` and `retryingWithoutBackoff` comes from a separate count.
- `completions` covers the last hour, or 30, 15 or 5 minutes when an hour would
  hold more than 250,000 completions. With more than that retained, the age of
  the 250,001st newest completion of the hour decides. When five minutes hold
  more too, the window starts right after it. `completedSince` returns the
  chosen start, and `retainedCompletions` how many the server keeps in total.
  Cancelled and killed invocations are not counted per handler.
- `runningByAge` counts the running invocations whose current attempt has lasted
  5, 15 and 30 minutes, 1, 3, 6 and 12 hours, and a day. `usualRunMs` and
  `longestRunMs` are what to compare it with: 99% and the longest of up to 1,000
  earlier runs of the handler, first attempt to completion. Without them, a
  stalled handler looks like a slow one. The lookup goes back a day through at
  most 250,000 completions of all handlers. It starts at the oldest running
  attempt, so what other handlers completed after a stall costs nothing, and
  tries again from now when it finds fewer than 20 runs; for a handler that
  still completes, the other way round. It runs for up to 10 handlers: first
  those that complete little now, and among them those that completed most before.
  A missing `usualRunMs` means unknown, not zero. A run includes the time it was
  suspended or backing off, because the server keeps no duration per attempt, so
  a handler that usually sleeps for an hour shows a stall hours later.
- `deployments` returns unregistered deployments and the versions of services
  with a failing handler. `failedDeployments` says which of them ran the example
  failures of a handler. It comes from `pinned_deployment_id` in the read by ID,
  because grouping `completions` by `deployment` can't use the index and takes
  over 10 seconds at the limit of 250,000.

Failed checks are listed in `unavailable`. Other checks still return results.

## Point APIs

All queries for one ID or a bounded ID list run in parallel. `IN (...)` lists are split into queries of at most 1,000 IDs: 1.8.2 plans long lists in quadratic time, so 8,000 IDs in one query took 0.8 s on V1 and 2.8–4.8 s on V2, and split 0.1–0.3 s.

| API                                | Query shape                                                                           |
| ---------------------------------- | ------------------------------------------------------------------------------------- |
| `GET /query/invocations/:id`       | `sys_invocation WHERE id = ...` `‖` `sys_vqueue_entry_status WHERE entry_id IN (...)` |
| `POST /query/invocations/statuses` | Narrow `sys_invocation WHERE id IN (...)` `‖` the same entry-status lookup            |
| `invocationJournalQuery`           | `sys_invocation` `‖` `sys_journal` `‖` `sys_journal_events` `‖` entry status          |

While a call runs, a refresh of its journal reads only what is new: entries from the last known `index` on, and events from the last known `appended_at` on together with the number of all its events. The new events replace the held ones of that same time, so events that share a timestamp are neither lost nor doubled. When the held events then don't add up to the server's number, for example because the server's clock went back, all events are read again. `journalCache.ts` holds both parts.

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
