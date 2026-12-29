# Writing SQL for the web UI

The `/query/*` handlers here run in the browser and send SQL to the Restate server's `/query` endpoint. It runs on the user's own cluster, next to their workload, and a cluster can hold hundreds of millions of invocations. Every rule below comes from a bug or a slow page we had. Numbers were measured on 1.57M invocations.

## Three kinds of servers

The same SQL can be right on one and wrong or slow on another. Check all of them.

| Server                     | How it differs                                                                           | Check in code                                                         |
| -------------------------- | ---------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| 1.8.1                      | Entries have no service or scope, `sys_invocation_status` has no live status             | none of the checks below                                              |
| 1.8.2 (engine V1, default) | Adds `effective_status`, `stage`, `completed`, `transitioned_at` and entry targets       | `usesInvocationStageColumns`, `usesVqueueTargetColumns`               |
| 1.8.2 with engine V2       | Adds indexes and `sys_*_stats`; `sys_vqueues` is a view of `sys_vqueue_entry_status`     | `usesQueryEngineV2`, `readsInvocationEntryIndexes`, `usesStatsTables` |
| 1.8.3 (not released yet)   | Adds affinity: `affinity_deployment_id` on invocations, `affinity_deployment` on entries | `usesInvocationAffinityColumns`, `usesVqueueAffinityColumn`           |

Ask `uiFeatures.ts`, never the version number. Older servers only have to keep working.

## Which table

| You need                                                     | Read                                                                                         |
| ------------------------------------------------------------ | -------------------------------------------------------------------------------------------- |
| Details of known invocations                                 | `sys_invocation WHERE id IN (…)`. Never scan it: it is a join over the whole history         |
| The live status of known invocations                         | `sys_vqueue_entry_status WHERE entry_id IN (…)`, mapped with `getInvocationStatusFromVqueue` |
| Live invocations                                             | `vqueueEntriesTable(features)` with the stages you want                                      |
| Filters entries don't have (key, caller, idempotency key, …) | `sys_invocation_status`. `invocationListFields.ts` says which table has which field          |
| Counts                                                       | `sys_*_stats`, then the `num_*` counters of `sys_vqueue_meta`, then a count                  |

Find the IDs with one narrow query, then read the details by ID. Send separate queries and merge them in code instead of joining big tables.

## Wrong results

- **`sys_invocation_status.status` is too coarse for live calls.** `invoked` means ready, running or backing off. Taking the newest 500 `invoked` rows and checking them afterwards showed an empty "Held up" list while 20,000 calls matched. Filter by the exact status in SQL: `effective_status`, or the entry's `stage` and `status`.
- **On V1, `sys_vqueues.deployment` is NULL during a call's first attempt.** A deployment with running calls looked drained. Filter with `queryEntryFilterClauses`: an exact read uses `sys_vqueue_entry_status`, which on V1 reads all finished calls too, and a partial scan looks those calls up by ID.
- **An exact answer comes from one query.** Between two, a call can finish, or resume on another deployment: the count said 0 while calls ran, and Kill could take a call that never matched.
- **`!=`, `NOT IN` and `NOT LIKE` drop NULL.** "Caller is not X" showed nothing, because calls from outside have no caller. Add `OR <column> IS NULL` for every column that can be empty.
- **`LIMIT` without `ORDER BY` promises no order.** On V2, selecting one more column switched the index and returned 25 other rows. Sort, or select only what the index holds and check the order.
- **Sort by enough columns.** `run_at` has whole seconds, so a queue's order is `has_lock DESC, run_at, sequence_number`.
- **`sys_scheduler` and `sys_invocation_state` can miss rows.** They live in memory of the partition leader, and without a leader they return nothing and no error. Never conclude from them that something doesn't exist.
- **Don't sample when the filter names one queue, one object or IDs.** The sample can miss all of it: the bulk dialog said 0 for a queue with 6,720 calls, and the exact count took 17 ms. A sample inside a subquery also reads every partition: 1M rows and 0 calls for an object with 40, instead of 41 rows.
- **Queue entries are not only calls.** An edit of an object's state waits in the same queue as a `mut_…` entry, and bulk actions skip it. Add `entry_kind = 'invocation'` when you count calls. In the stats tables the column is `kind`.
- **Say when a result is partial.** If a bound or a sample can cut it, return `isPartial`.
- **A bulk action takes exactly what the page shows:** every match, also past a bound, and nothing else. "Cancel all" in an object's inbox also took the running call and calls of shared handlers, because its filter named the key and not the queue.

## Slow queries

- **List the stages you want.** `stage != 'finished'` reads all finished calls too.
- **`ORDER BY … LIMIT 25` still reads everything that matches,** unless a V2 index has that order. On V2 the index helps only when enough rows match: a filter on a column outside the index (idempotency key, caller, service type) that matches almost nothing walks the whole index, 5-11 s. `ORDER BY CAST(created_at AS BIGINT)` scans the table instead, 0.3 s: use it only for filters that always match few rows.
- **Pin the partition when you know the ID, or the scope or key.** These conditions narrow a scan:

  | Table                                    | V1                                   | V2 also                        |
  | ---------------------------------------- | ------------------------------------ | ------------------------------ |
  | `sys_invocation_status`                  | `id`; `scope`; `scope IS NULL` + key |                                |
  | `sys_vqueues`, `sys_vqueue_entry_status` | entry ID; queue ID                   | `scope`; `scope IS NULL` + key |
  | `sys_vqueue_meta`                        | `id`; `scope`                        | `scope IS NULL` + `lock_name`  |
  | `state`, `sys_promise`                   | `scope`; `scope IS NULL` + key       |                                |

- **At most about 1,000 IDs in one `IN` that finds rows by ID.** On 1.8.2, planning 8,000 takes 1-4 s. `chunkIds` splits them into parallel queries, which are faster. Beside a stage scan (`… OR entry_id IN (…)`) the list is only a filter: 5,000 IDs take 20 ms.
- **Use `IN (SELECT …)` only with a `LIMIT` inside,** and only in `WHERE`: 1.8.1 can't plan it in `SELECT` or `CASE`. On 1.8.1 never put it on a `LIMIT` sample of `sys_vqueues`, because the server stalls: put the sample inside the subquery.
- **Keep the bound when you change the table.** Partial scan reads at most 1M rows. A fix that switched such a query to an exact read made it grow with the whole history again, and a lab as big as the sample didn't show it. Compare with a sample much smaller than the table.
- **Aggregate on the server.** `sys_virtual_object_stats` has a row per object and handler: adding them up in the browser downloaded 65 MB, `SUM(…) GROUP BY` returns 5 rows in 0.3 s. `sys_service_stats` is faster but has no service type, and a service can change its type.
- **Lists read `entry_lite_json`, never `entry_json`,** which holds whole inputs and outputs. Load a payload when the user opens it.
- **Every poll needs an end.** Stop when the call is finished, also when an ID is gone or a row can't be shown, and slow down after an error instead of stopping.

## Before you finish

1. Reuse a query if `queryDefinitions.ts` has one. A new or changed query gets its real `shape` and `tables` there.
2. Escape every value: `quoteSqlString`, `quoteSqlContainsPattern` (a typed `%` or `_` is not a wildcard), `scopeClause`. No scope means `scope IS NULL`, not any scope.
3. Assert the full SQL in a spec, once per kind of server (the `features` argument of the test harness). A spec that answers `query` itself builds its context with `testContext`. Then plan the statements on a server: `EXPLAIN_ON=<admin URL> pnpm vitest run --project node libs/data-access/query` fails on SQL that this server can't plan, and CI does the same on every supported server. It doesn't prove that the rows are right, so do step 4 too.
4. Run it on real servers: `pnpm dev:server 1.8.1`, `1.8.2` and `1.8.2-engine-v2`. On that last one the header `x-restate-query-engine: v1` or `v2` picks the engine per request. Compare the rows with a plain, slow query that is obviously right. Include calls on their first attempt, calls without a key, caller or scope, and a filter that matches nothing.
5. Read `EXPLAIN ANALYZE` on many rows: how many rows leave the scan matters more than the time. `/query-stats` in the dev UI shows every query of a page.

The exact plans of the invocation list and counts are in `src/lib/handlers/invocationsV2/README.md`; stats and index tables are in `src/lib/handlers/indexes/README.md`. Update them when a query changes.
