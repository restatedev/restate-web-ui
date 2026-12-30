export interface QueryDefinition {
  description: string;
  // Generalized SQL shape — not the exact statement, but structurally
  // faithful: WHERE, GROUP BY, ORDER BY, LIMIT, joins, subqueries, and window
  // functions appear iff the real query has them, since they drive
  // performance. `?` is one dynamic value, `(…)` a dynamic id list,
  // `<filters>`/`<sort>` caller-driven fragments, and `[ ]` an optional part.
  shape: string;
  tables: readonly string[];
  // The statement's handler code still exists but no UI surface reaches it
  // anymore. Skip these when reading the catalog; delete the entry together
  // with the handler.
  deprecated?: boolean;
}

// Catalog of every SQL statement the UI sends to the Restate /query endpoint.
// Each `context.query(sql, id)` call site references one entry; the compiler
// rejects unknown ids, so this file always lists the complete set. Ids are
// stable identifiers used by the query-stats page to aggregate executions;
// call sites with the same intent and shape share one id.
export const QUERY_DEFINITIONS = {
  'deployments/drained': {
    description:
      'Identify deployments no longer referenced by any service or unfinished invocation, so the UI can mark them as drained.',
    shape:
      "WITH active AS (SELECT deployment_id FROM sys_service WHERE deployment_id IS NOT NULL UNION SELECT <deployment | COALESCE(deployment, affinity_deployment), where the server has it> FROM sys_vqueue_entry_status WHERE stage IN ('inbox', 'running', 'suspended', 'paused') AND … IS NOT NULL) SELECT id FROM sys_deployment EXCEPT SELECT id FROM active",
    tables: ['sys_deployment', 'sys_service', 'sys_vqueue_entry_status'],
  },
  'deployments/drained-from-stats': {
    description:
      'Identify deployments no longer referenced by any service or unfinished entry, using the deployment stats table.',
    shape:
      "WITH active AS (SELECT deployment_id FROM sys_service WHERE deployment_id IS NOT NULL UNION SELECT deployment_id FROM sys_deployment_stats WHERE stage IN ('inbox', 'running', 'suspended', 'paused')) SELECT id FROM sys_deployment EXCEPT SELECT id FROM active",
    tables: ['sys_deployment', 'sys_service', 'sys_deployment_stats'],
  },
  'deployments/waiting-invocations': {
    description:
      'List unfinished invocations whose entry names no deployment, to find the deployments they wait for.',
    shape:
      "SELECT entry_id FROM <sys_vqueue_entry_status (V2) | sys_vqueues (V1)> WHERE stage IN ('inbox', 'running', 'suspended', 'paused') AND deployment IS NULL [AND affinity_deployment IS NULL, where the server has it] AND entry_kind = 'invocation' LIMIT 5001",
    tables: ['sys_vqueues', 'sys_vqueue_entry_status'],
  },
  'deployments/waiting-invocation-targets': {
    description:
      'Find the deployments that waiting invocations must or prefer to start on, so they do not count as drained.',
    shape:
      'SELECT DISTINCT affinity_deployment_id FROM sys_invocation_status WHERE id IN (≤1000 IDs) AND pinned_deployment_id IS NULL AND affinity_deployment_id IS NOT NULL',
    tables: ['sys_invocation_status'],
  },
  'deployments/all-waiting-invocation-targets': {
    description:
      'Same, for every waiting invocation. Reads the whole history, so it runs only in the dialogs that delete several deployments and only when more than 5,000 invocations wait.',
    shape:
      "SELECT DISTINCT affinity_deployment_id FROM sys_invocation_status WHERE status != 'completed' AND pinned_deployment_id IS NULL AND affinity_deployment_id IS NOT NULL",
    tables: ['sys_invocation_status'],
  },
  'indexes/busy-vqueues': {
    description:
      'List VQueues with entry counts per stage from the busy-VQueue index, busiest first.',
    shape:
      'SELECT vqueue_id FROM _idx_busy_vqueue ORDER BY total_non_completed DESC, last_modified DESC LIMIT ?',
    tables: ['_idx_busy_vqueue'],
  },
  'indexes/count-entries-by-service': {
    description:
      'Count entries for the batch dialog from the per-service entry index.',
    shape:
      'SELECT COUNT(*) FROM _idx_entry_by_service WHERE [stage IN (…)] [AND service_name IN (…)]',
    tables: ['_idx_entry_by_service'],
  },
  'indexes/count-entries-by-stage': {
    description:
      'Count entries for the batch dialog from the per-stage entry index.',
    shape: 'SELECT COUNT(*) FROM _idx_entry_by_stage WHERE [stage IN (…)]',
    tables: ['_idx_entry_by_stage'],
  },
  'indexes/count-entries-by-virtual-object': {
    description:
      'Count entries for the batch dialog from the per-object entry index.',
    shape:
      'SELECT COUNT(*) FROM _idx_entry_by_virtual_object WHERE service_name = ? [AND scope = ?] AND key = ? [AND stage IN (…)]',
    tables: ['_idx_entry_by_virtual_object'],
  },
  'indexes/entries-by-service': {
    description:
      'List a service’s entries by most recent stage transition from the per-service index.',
    shape:
      'SELECT entry_id[, transitioned_at] FROM _idx_entry_by_service WHERE [stage IN (…) AND] service_name IN (…) [AND transitioned_at <=|>= ?] [ORDER BY transitioned_at DESC] LIMIT ?',
    tables: ['_idx_entry_by_service'],
  },
  'indexes/entries-by-stage': {
    description:
      'List entries in a stage by most recent transition from the per-stage index.',
    shape:
      'SELECT entry_id[, transitioned_at] FROM _idx_entry_by_stage [WHERE [stage IN (…)] [AND transitioned_at <=|>= ?]] [ORDER BY transitioned_at DESC] LIMIT ?',
    tables: ['_idx_entry_by_stage'],
  },
  'indexes/entries-by-virtual-object': {
    description:
      'List a virtual object’s entries by most recent stage transition from the per-object index.',
    shape:
      'SELECT entry_id[, transitioned_at] FROM _idx_entry_by_virtual_object WHERE service_name = ? [AND scope …] AND key = ? [AND stage IN (…)] [AND transitioned_at <=|>= ?] [ORDER BY transitioned_at DESC] LIMIT ?',
    tables: ['_idx_entry_by_virtual_object'],
  },
  'indexes/entries-next-at-by-virtual-object': {
    description:
      'List a virtual object’s entries by next scheduled time from the per-object next-at index.',
    shape:
      "SELECT entry_id, stage, next_at, seq FROM _idx_entry_next_at_by_virtual_object WHERE service_name = ? AND scope … AND key = ? AND stage = 'inbox' ORDER BY next_at ASC, seq ASC LIMIT ?",
    tables: ['_idx_entry_next_at_by_virtual_object'],
  },
  'indexes/service-type': {
    description:
      'Check that the filtered services are virtual objects before using the per-object entry index.',
    shape:
      "SELECT name FROM sys_service WHERE ty = 'virtual_object' AND name IN (…)",
    tables: ['sys_service'],
  },
  'invocations/by-ids': {
    description:
      'Hydrate invocation rows for a set of ids selected by a previous query (queue entries, recent virtual object invocations, workflow runs).',
    shape:
      "SELECT <list columns> FROM sys_invocation WHERE id IN (…) [AND status <> 'completed']",
    tables: ['sys_invocation'],
  },
  'invocations/get': {
    description:
      'Load a single invocation’s full row for detail surfaces (invocation page, journal, VQueue snapshot focus).',
    shape: 'SELECT <all columns> FROM sys_invocation WHERE id = ?',
    tables: ['sys_invocation'],
  },
  'invocations/journal-entries': {
    description:
      'Load the journal entries of an invocation for the journal timeline: all of them, or from the last known index while polling a V2 journal.',
    shape:
      'SELECT <entry columns [+ raw]> FROM sys_journal WHERE id = ? [AND index >= ?] ORDER BY index',
    tables: ['sys_journal'],
  },
  'invocations/journal-entry-metadata': {
    description:
      'Fetch a journal entry’s lightweight metadata (optionally raw payload) for the entry side panel.',
    shape:
      'SELECT <lite columns [+ raw]> FROM sys_journal WHERE id = ? AND index = ?',
    tables: ['sys_journal'],
  },
  'invocations/journal-entry-payloads': {
    description:
      'Fetch a journal entry’s payloads (input/output/results) when the user opens them.',
    shape:
      "SELECT entry_type, entry_json, CASE WHEN entry_type = 'Input' THEN raw END AS raw FROM sys_journal WHERE id = ? AND index = ?",
    tables: ['sys_journal'],
  },
  'invocations/journal-events': {
    description:
      'Load an invocation’s journal events (errors, pauses, lifecycle) for the journal timeline.',
    shape:
      "SELECT <event columns> FROM sys_journal_events WHERE id = ? AND event_type IN ('Paused', 'TransientError', 'Suspended') [AND appended_at >= <last known event> UNION ALL SELECT count(*) FROM sys_journal_events WHERE id = ? AND event_type IN (…)] ORDER BY appended_at",
    tables: ['sys_journal_events'],
  },
  'invocations/paused-error': {
    description:
      'Fetch the pause event with its last failure for a paused invocation’s error panel.',
    shape:
      "SELECT <event columns> FROM sys_journal_events WHERE id = ? AND event_type = 'Paused' ORDER BY appended_at DESC LIMIT 1",
    tables: ['sys_journal_events'],
  },
  'invocations/statuses': {
    description:
      'Refresh the live status of the invocations currently visible (tables, journal links).',
    shape: 'SELECT <status columns> FROM sys_invocation WHERE id IN (…)',
    tables: ['sys_invocation'],
  },
  'invocations/transient-error': {
    description:
      'Fetch the latest transient error event for an invocation’s error popover.',
    shape:
      "SELECT <event columns> FROM sys_journal_events WHERE id = ? AND event_type = 'TransientError' ORDER BY appended_at DESC LIMIT 1",
    tables: ['sys_journal_events'],
  },
  'invocations-v2/best-effort-candidates': {
    description:
      'Select coarse invocation candidates for the invocations list when VQueue-owned statuses cannot be resolved from one source. Workflow runs with a state filter start from the matching state: joined the other way round, the runs are kept in memory and big environments fail.',
    shape:
      'SELECT id[, <sort>] FROM sys_invocation_status WHERE status IN (…) [AND <filters>] [AND <sort> <=|>= ?] [ORDER BY <sort> NULLS LAST] LIMIT ≤1000 [sampled: FROM (… LIMIT 1000000)] | Workflow runs with a state filter read FROM (SELECT service_name, service_key, scope FROM state WHERE service_name IN (…) AND (<key = ? AND value_utf8 filter> [OR …]) [GROUP BY service_name, service_key, scope HAVING BOOL_OR(<filter>) AND …]) JOIN sys_invocation_status ON <service, key and scope>',
    tables: ['sys_invocation_status', 'state'],
  },
  'invocations-v2/candidate-invocation-count': {
    description:
      'Count invocations matching the filters only invocation status has, to detect when the bounded semi-join made a list, count or summary read from VQueue entries partial.',
    shape:
      'SELECT COUNT(1) FROM (SELECT id FROM sys_invocation_status WHERE <filters> LIMIT 100001)',
    tables: ['sys_invocation_status'],
  },
  'invocations-v2/candidate-queue-count': {
    description:
      'Count matching VQueues to detect when the bounded queue selection made the invocations list or count partial.',
    shape:
      'SELECT COUNT(1) FROM (SELECT id FROM sys_vqueue_meta WHERE <queue filters> LIMIT 100001)',
    tables: ['sys_vqueue_meta'],
  },
  'invocations-v2/candidate-statuses-by-ids': {
    description:
      'Resolve VQueue-owned statuses for a bounded batch candidate set without hydrating invocation details.',
    shape:
      'SELECT entry_id, stage, status FROM sys_vqueue_entry_status WHERE entry_id IN (…)',
    tables: ['sys_vqueue_entry_status'],
  },
  'invocations-v2/candidates-from-status-planned': {
    description:
      'Select terminal-status invocation candidates from the status table within a VQueue-planned invocations list. Workflow runs with a state filter start from the matching state: joined the other way round, the runs are kept in memory and big environments fail.',
    shape:
      'SELECT id[, <sort>] FROM sys_invocation_status WHERE <status predicate> [AND <filters>] [AND <sort> <=|>= ?] [ORDER BY <sort | CAST(<sort> AS BIGINT) on V2 with an idempotency key or caller ID> NULLS LAST] LIMIT ≤1000 [sampled: FROM (… LIMIT 1000000)] | Workflow runs with a state filter read FROM (SELECT service_name, service_key, scope FROM state WHERE service_name IN (…) AND (<key = ? AND value_utf8 filter> [OR …]) [GROUP BY service_name, service_key, scope HAVING BOOL_OR(<filter>) AND …]) JOIN sys_invocation_status ON <service, key and scope>',
    tables: ['sys_invocation_status', 'state'],
  },
  'invocations-v2/candidates-from-vqueue-meta': {
    description:
      'Select invocation candidates for the invocations list from VQueues bounded by queue-level metadata filters.',
    shape:
      'SELECT entry_id[, <sort>] FROM <sys_vqueue_entry_status (V2, or a deployment filter without the ID lookup) | sys_vqueues (V1)> WHERE id IN (SELECT id FROM sys_vqueue_meta WHERE <queue filters> LIMIT 100000) [AND <stage/status>] [AND <sort> <=|>= ?] [ORDER BY <sort> NULLS LAST] LIMIT ≤1000 [sampled, entries with target columns: FROM (… LIMIT 1000000)]',
    tables: ['sys_vqueues', 'sys_vqueue_entry_status', 'sys_vqueue_meta'],
  },
  'invocations-v2/candidates-from-vqueues': {
    description:
      'Select invocation candidates for the invocations list directly from VQueue entries (preferred source).',
    shape:
      'SELECT entry_id[, <sort>] FROM <sys_vqueue_entry_status (V2, or a deployment filter without the ID lookup) | sys_vqueues (V1)> [WHERE <stage/status> AND <filters> [AND entry_id IN (SELECT id FROM <sys_invocation_status | sampled, entries without target columns, no scope or key pins a partition: (SELECT … FROM sys_invocation_status LIMIT 1000000)> WHERE <filters only it has> LIMIT 100000)] [AND <sort> <=|>= ?]] [ORDER BY <sort> NULLS LAST] LIMIT ≤1000 [sampled: FROM (… LIMIT 1000000)]',
    tables: ['sys_vqueues', 'sys_vqueue_entry_status', 'sys_invocation_status'],
  },
  'invocations-v2/count-from-status-and-state': {
    description:
      'Count invocations matching the current filters, combining stored status with live execution state when needed.',
    shape:
      'SELECT COUNT(1) FROM sys_invocation_status [LEFT JOIN sys_invocation_state ON id, without stage columns] [WHERE <filters>] [sampled: FROM (… LIMIT 1000000)]',
    tables: ['sys_invocation_status', 'sys_invocation_state'],
  },
  'invocations-v2/count-from-status-planned': {
    description:
      'Count invocations matching the current filters from stored invocation status.',
    shape:
      'SELECT COUNT(1) FROM sys_invocation_status [WHERE <status/filter predicates>] [sampled: FROM (… LIMIT 1000000)]',
    tables: ['sys_invocation_status'],
  },
  'invocations-v2/count-from-vqueue-meta': {
    description:
      'Count invocations matching the current filters, using queue metadata to narrow the VQueues scanned. Leaves state mutations out.',
    shape:
      "SELECT COUNT(1) FROM <sys_vqueue_entry_status (V2, or a deployment filter without the ID lookup) | sys_vqueues (V1)> WHERE id IN (SELECT id FROM sys_vqueue_meta WHERE <queue filters> [LIMIT 100000, sampled request on entries without target columns]) AND entry_kind = 'invocation' [AND <stage/status>] [sampled, entries with target columns: FROM (… LIMIT 1000000)]",
    tables: ['sys_vqueues', 'sys_vqueue_entry_status', 'sys_vqueue_meta'],
  },
  'invocations-v2/count-from-vqueues': {
    description:
      'Count invocations matching the current filters directly from VQueue entries. Leaves state mutations out.',
    shape:
      "SELECT COUNT(1) FROM <sys_vqueue_entry_status (V2, or a deployment filter without the ID lookup) | sys_vqueues (V1)> WHERE entry_kind = 'invocation' [AND <stage/status>] [AND <filters>] [AND entry_id IN (SELECT id FROM <sys_invocation_status | sampled, entries without target columns, no scope or key pins a partition: (SELECT … FROM sys_invocation_status LIMIT 1000000)> WHERE <filters only it has> LIMIT 100000)] [sampled: FROM (… LIMIT 1000000)]",
    tables: ['sys_vqueues', 'sys_vqueue_entry_status', 'sys_invocation_status'],
  },
  'invocations-v2/finished-breakdown-from-vqueues': {
    description:
      'Break down finished invocation outcomes from VQueue entries for the Completed facet.',
    shape:
      "SELECT status, COUNT(1) FROM <sys_vqueue_entry_status (V2) | sys_vqueues (V1)> WHERE stage = 'finished' [AND (scope = ? | id IN (SELECT id FROM sys_vqueue_meta WHERE scope = ? AND num_finished > 0 LIMIT 100000), without target columns)] [AND transitioned_at >= ? AND < ?] GROUP BY status [sampled: FROM (… LIMIT 1000000)]",
    tables: ['sys_vqueues', 'sys_vqueue_entry_status', 'sys_vqueue_meta'],
  },
  'invocations-v2/completed-timeline-from-vqueues': {
    description:
      'Count retained completions for one bounded time window by outcome, time and service.',
    shape:
      "SELECT date_bin(INTERVAL ?, transitioned_at, TIMESTAMP ?), target_service_name, status, COUNT(1) FROM sys_vqueue_entry_status WHERE stage = 'finished' AND entry_kind = 'invocation' AND transitioned_at >= ? AND transitioned_at < ? GROUP BY GROUPING SETS ((date_bin(…), status), (target_service_name, status))",
    tables: ['sys_vqueue_entry_status'],
  },
  'invocations-v2/waiting-by-service': {
    description:
      'Count due invocations per service and identified blocked queue, without backing-off ones. Reads the inbox.',
    shape:
      "SELECT target_service_name, CASE WHEN vqueue_id IN (…) THEN vqueue_id END AS queue_id, MIN(scope), COUNT(1), MIN(CASE WHEN next_at > transitioned_at THEN next_at ELSE transitioned_at END) FROM sys_vqueue_entry_status WHERE stage = 'inbox' AND status IN ('new', 'scheduled', 'ready', 'yielded') AND entry_kind = 'invocation' AND next_at <= ? GROUP BY target_service_name, queue_id",
    tables: ['sys_vqueue_entry_status'],
  },
  'invocations-v2/attention-problems': {
    description:
      'Count paused and backing-off invocations per handler in 16 buckets by the last character of the ID, with the latest invocation of each bucket. The buckets give up to 16 examples per handler in one pass over the transition index.',
    shape:
      "SELECT target_service_name, target_handler_name, status, ascii(right(entry_id, 1)) % 16 AS bucket, COUNT(1), SUM(CASE WHEN transitioned_at >= ? THEN 1 ELSE 0 END), MIN(transitioned_at), first_value(entry_id ORDER BY transitioned_at DESC, entry_id) FROM sys_vqueue_entry_status WHERE status IN ('paused', 'backing-off') AND entry_kind = 'invocation' GROUP BY target_service_name, target_handler_name, status, bucket",
    tables: ['sys_vqueue_entry_status'],
  },
  'invocations-v2/attention-fast-retries': {
    description:
      'Find invocations on their fifth or later attempt whose latest attempt failed, retried without a backoff of 2 s. They keep their running slot, and only the invoker knows about them.',
    shape:
      'SELECT id, last_failure_error_code, substr(last_failure, 1, 1000) FROM sys_invocation_state WHERE retry_count >= 5 AND last_failure IS NOT NULL LIMIT 1000',
    tables: ['sys_invocation_state'],
  },
  'invocations-v2/attention-fast-retry-count': {
    description:
      'Count all invocations in fast retries when more than 1,000 were found.',
    shape:
      'SELECT COUNT(1) FROM sys_invocation_state WHERE retry_count >= 5 AND last_failure IS NOT NULL',
    tables: ['sys_invocation_state'],
  },
  'invocations-v2/attention-fast-retry-entries': {
    description: 'Look up the handlers of the invocations in fast retries.',
    shape:
      "SELECT entry_id, target_service_name, target_handler_name, transitioned_at FROM sys_vqueue_entry_status WHERE entry_id IN (…) AND stage = 'running'",
    tables: ['sys_vqueue_entry_status'],
  },
  'invocations-v2/attention-running': {
    description:
      'Count running invocations per handler, and attempts running for at least 5, 15 and 30 minutes, 1, 3, 6 and 12 hours, and a day.',
    shape:
      "SELECT target_service_name, target_handler_name, COUNT(1), SUM(CASE WHEN transitioned_at <= ? THEN 1 ELSE 0 END), SUM(CASE WHEN transitioned_at <= ? THEN 1 ELSE 0 END), SUM(CASE WHEN transitioned_at <= ? THEN 1 ELSE 0 END), SUM(CASE WHEN transitioned_at <= ? THEN 1 ELSE 0 END), SUM(CASE WHEN transitioned_at <= ? THEN 1 ELSE 0 END), SUM(CASE WHEN transitioned_at <= ? THEN 1 ELSE 0 END), SUM(CASE WHEN transitioned_at <= ? THEN 1 ELSE 0 END), SUM(CASE WHEN transitioned_at <= ? THEN 1 ELSE 0 END), MIN(transitioned_at) FROM sys_vqueue_entry_status WHERE stage = 'running' AND entry_kind = 'invocation' GROUP BY target_service_name, target_handler_name",
    tables: ['sys_vqueue_entry_status'],
  },
  'invocations-v2/attention-handler-stats': {
    description:
      'Count invocations per handler and status, retained completions included, as the baseline for recent failures.',
    shape:
      "SELECT service_name, handler, status, SUM(num_entries) FROM sys_service_stats WHERE kind = 'invocation' GROUP BY service_name, handler, status",
    tables: ['sys_service_stats'],
  },
  'invocations-v2/attention-completion-window': {
    description:
      'Find how far back the newest 250,000 completions of the last hour reach, to pick a completion window that holds no more. Runs only when more than that are retained.',
    shape:
      "SELECT COUNT(1), MIN(transitioned_at) FROM (SELECT transitioned_at FROM sys_vqueue_entry_status WHERE stage = 'finished' AND entry_kind = 'invocation' AND transitioned_at >= ? ORDER BY transitioned_at DESC LIMIT 250001)",
    tables: ['sys_vqueue_entry_status'],
  },
  'invocations-v2/attention-completions': {
    description:
      'Count recent completions per handler and outcome, with up to 16 examples of failures per handler.',
    shape:
      "SELECT target_service_name, target_handler_name, status, CASE WHEN status = 'failed' THEN ascii(right(entry_id, 1)) % 16 END AS bucket, COUNT(1), MIN(transitioned_at), MAX(transitioned_at), first_value(entry_id ORDER BY transitioned_at DESC, entry_id) FROM sys_vqueue_entry_status WHERE stage = 'finished' AND entry_kind = 'invocation' AND transitioned_at >= ? AND transitioned_at < ? GROUP BY target_service_name, target_handler_name, status, bucket",
    tables: ['sys_vqueue_entry_status'],
  },
  'invocations-v2/attention-usual-run': {
    description:
      'Read how long earlier invocations of one handler took from first attempt to completion: 99% of them, and the longest. Tells a stalled handler from a slow one. Uses up to 1,000 of them, found among the 250,000 completions before the oldest running attempt or before now. Runs for up to 10 handlers with attempts of 15 minutes or more, or of 5 minutes or more while little completes.',
    shape:
      "SELECT COUNT(run_ms), approx_percentile_cont(run_ms, 0.99), MAX(run_ms) FROM (SELECT CAST(transitioned_at AS BIGINT) - CAST(first_attempt_at AS BIGINT) AS run_ms FROM sys_vqueue_entry_status WHERE entry_id IN (SELECT entry_id FROM (SELECT entry_id, transitioned_at, status, target_service_name, target_handler_name FROM sys_vqueue_entry_status WHERE stage = 'finished' AND entry_kind = 'invocation' AND transitioned_at >= ? AND transitioned_at <= ? ORDER BY transitioned_at DESC LIMIT 250000) WHERE status IN ('succeeded', 'failed') AND target_service_name = ? AND target_handler_name = ? ORDER BY transitioned_at DESC LIMIT 1000))",
    tables: ['sys_vqueue_entry_status'],
  },
  'invocations-v2/attention-deployment-stats': {
    description:
      'Count invocations per deployment, service and status, to find the ones pinned to an unregistered deployment and to compare failures between deployments.',
    shape:
      'SELECT deployment_id, service_name, status, SUM(num_entries) FROM sys_deployment_stats GROUP BY deployment_id, service_name, status',
    tables: ['sys_deployment_stats'],
  },
  'invocations-v2/attention-error-times': {
    description:
      'Find when up to 400 paused and backing-off invocations first and last recorded an error of each command. Returns only times, since a long-retrying invocation can keep tens of thousands of error events.',
    shape:
      "SELECT id, COALESCE(event_json->>'related_command_index', event_json->'last_failure'->>'related_command_index', CONCAT('after ', after_journal_entry_index)) AS step, MIN(appended_at), MAX(appended_at) FROM sys_journal_events WHERE id IN (…) AND event_type IN ('Paused', 'TransientError') GROUP BY id, step",
    tables: ['sys_journal_events'],
  },
  'invocations-v2/attention-errors': {
    description:
      'Read the latest pause or retry error of these invocations, by the times found first.',
    shape:
      "SELECT id, appended_at, event_json FROM sys_journal_events WHERE id IN (…) AND event_type IN ('Paused', 'TransientError') AND appended_at IN (…)",
    tables: ['sys_journal_events'],
  },
  'invocations-v2/attention-failures': {
    description:
      'Read the failures and deployments of up to 400 recently failed invocations.',
    shape:
      'SELECT id, completion_failure, completion_failure_code, pinned_deployment_id FROM sys_invocation_status WHERE id IN (…)',
    tables: ['sys_invocation_status'],
  },
  'invocations-v2/blocked-queues': {
    description: 'Look up individual blockers, checking for a partial result.',
    shape:
      "SELECT id, blocked_on, blocked_on_json FROM sys_scheduler WHERE status = 'blocked' LIMIT 10001",
    tables: ['sys_scheduler'],
  },
  'invocations-v2/lock-holders': {
    description:
      'Look up lock holders for due queues and match by scope and lock name.',
    shape:
      'SELECT scope, lock_name, acquired_at, acquired_by FROM sys_locks WHERE lock_name IN (…) LIMIT 10001',
    tables: ['sys_locks'],
  },
  'invocations-v2/lock-holder-entries': {
    description:
      'Verify that each invocation still holds a lock and get its current status.',
    shape:
      "SELECT entry_id, target_service_name, target_handler_name, status FROM sys_vqueue_entry_status WHERE entry_id IN (…) AND has_lock = TRUE AND entry_kind = 'invocation'",
    tables: ['sys_vqueue_entry_status'],
  },
  'invocations-v2/first-attempt-deployments': {
    description:
      'Find which running calls in their first attempt run on the filtered deployment, on engine V1.',
    shape:
      'SELECT entry_id FROM sys_vqueue_entry_status WHERE entry_id IN (≤1000 IDs) AND <deployment filter>',
    tables: ['sys_vqueue_entry_status'],
  },
  'invocations-v2/first-attempt-entries': {
    description:
      'Find running calls whose VQueue entry has no deployment yet, so that a partial scan with a deployment filter can look them up by ID on engine V1.',
    shape:
      "SELECT entry_id FROM sys_vqueues WHERE stage = 'running' AND deployment IS NULL LIMIT 5001",
    tables: ['sys_vqueues'],
  },
  'invocations-v2/flow-control-meta': {
    description:
      'Hydrate queue counts and stage averages for the VQueues of the listed invocations.',
    shape:
      'SELECT <counters, stage averages> FROM sys_vqueue_meta WHERE id IN (…)',
    tables: ['sys_vqueue_meta'],
  },
  'invocations-v2/last-failure': {
    description:
      'Read the error code and related command index and type of the last retry error, or of the failure that paused the invocation, for the error kind on list rows.',
    shape:
      "SELECT id, last_value(<error code, related command index and type of the error or of the pause's last failure> ORDER BY appended_at) FROM sys_journal_events WHERE id IN (…) AND event_type IN ('TransientError', 'Paused') GROUP BY id",
    tables: ['sys_journal_events'],
  },
  'invocations-v2/flow-control-scheduler': {
    description:
      'Hydrate scheduler status (blocked reasons, head entry) for the VQueues of the listed invocations.',
    shape: 'SELECT <scheduler columns> FROM sys_scheduler WHERE id IN (…)',
    tables: ['sys_scheduler'],
  },
  'invocations-v2/inbox-due-for-services': {
    description:
      'Compute due/not-due inbox counts for selected services from VQueue entries (inbox breakdown).',
    shape:
      "SELECT COUNT(1) AS total, SUM(CASE WHEN first_runnable_at <= ?) AS due, SUM(CASE WHEN first_runnable_at > ?) AS not_due FROM <sys_vqueue_entry_status (V2) | sys_vqueues (V1)> WHERE stage = 'inbox' AND (target_service_name IN (…) | id IN (SELECT id FROM sys_vqueue_meta WHERE service_name IN (…) AND num_inbox > 0 LIMIT 100000), without target columns)",
    tables: ['sys_vqueues', 'sys_vqueue_entry_status', 'sys_vqueue_meta'],
  },
  'invocations-v2/inbox-due-from-vqueues': {
    description:
      'Compute overall due/not-due inbox counts from VQueue entries (inbox breakdown).',
    shape:
      "SELECT COUNT(1) AS total, SUM(CASE WHEN first_runnable_at <= ?) AS due, SUM(CASE WHEN first_runnable_at > ?) AS not_due FROM <sys_vqueue_entry_status (V2) | sys_vqueues (V1)> WHERE stage = 'inbox'",
    tables: ['sys_vqueues', 'sys_vqueue_entry_status'],
  },
  'invocations-v2/inbox-status-for-services': {
    description:
      'Break down inbox entry statuses for selected services from VQueue entries.',
    shape:
      "SELECT status, COUNT(1) FROM <sys_vqueue_entry_status (V2) | sys_vqueues (V1)> WHERE stage = 'inbox' AND (target_service_name IN (…) [AND scope = ?] | id IN (SELECT id FROM sys_vqueue_meta WHERE service_name IN (…) [AND scope = ?] AND num_inbox > 0 LIMIT 100000), without target columns) GROUP BY status",
    tables: ['sys_vqueues', 'sys_vqueue_entry_status', 'sys_vqueue_meta'],
  },
  'invocations-v2/inbox-status-from-vqueues': {
    description: 'Break down overall inbox entry statuses from VQueue entries.',
    shape:
      "SELECT status, COUNT(1) FROM <sys_vqueue_entry_status (V2) | sys_vqueues (V1)> WHERE stage = 'inbox' GROUP BY status [sampled: FROM (… LIMIT 1000000)]",
    tables: ['sys_vqueues', 'sys_vqueue_entry_status'],
  },
  'invocations-v2/rows-by-ids': {
    description:
      'Hydrate complete invocation rows for the invocations list’s selected candidate ids.',
    shape:
      'SELECT <list columns> FROM sys_invocation WHERE id IN (≤500 ids) [AND <filters>] [ORDER BY <sort> NULLS LAST]',
    tables: ['sys_invocation'],
  },
  'invocations-v2/summary-from-status-and-state': {
    description:
      'Group filtered invocation counts by service and status for the invocations summary.',
    shape:
      'SELECT service, effective_status | <status CASE>, COUNT(1) FROM sys_invocation_status [LEFT JOIN sys_invocation_state ON id, without stage columns] [WHERE <filters>] GROUP BY service, bucket [sampled: FROM (… LIMIT 1000000)]',
    tables: ['sys_invocation_status', 'sys_invocation_state'],
  },
  'invocations-v2/summary-vqueue-entries': {
    description:
      'Count invocations per stage, status and service from VQueue entries when a summary filter exists only there, such as Backoffs.',
    shape:
      'SELECT stage, status [, target_service_name], COUNT(1) FROM <sys_vqueue_entry_status (V2, or a deployment filter without the ID lookup) | sys_vqueues (V1)> WHERE [<stage/status pin> AND] <entry filters> [AND entry_id IN (SELECT id FROM <sys_invocation_status | sampled, entries without target columns, no scope or key pins a partition: (SELECT … FROM sys_invocation_status LIMIT 1000000)> WHERE <filters only it has> LIMIT 100000)] GROUP BY stage, status [, target_service_name] [sampled: FROM (SELECT <columns> FROM … [WHERE <stage pin>] LIMIT 1000000)]',
    tables: ['sys_vqueues', 'sys_vqueue_entry_status', 'sys_invocation_status'],
  },
  'invocations-v2/summary-vqueue-finished': {
    description:
      'Break down finished-entry outcomes for the invocations summary’s Completed stage.',
    shape:
      "SELECT status, COUNT(1) FROM <sys_vqueue_entry_status (V2) | sys_vqueues (V1)> WHERE stage = 'finished' [AND scope IN (…), V2 | AND id IN (SELECT id FROM sys_vqueue_meta WHERE <filters> AND num_finished > 0 LIMIT 100000)] GROUP BY status [sampled, unless the sys_vqueue_meta subquery runs on entries without target columns: FROM (… [AND scope IN (…), V2] LIMIT 1000000)]",
    tables: ['sys_vqueues', 'sys_vqueue_entry_status', 'sys_vqueue_meta'],
  },
  'invocations-v2/summary-vqueue-inbox': {
    description:
      'Break down inbox-stage entry statuses for the invocations summary’s Inbox stage.',
    shape:
      "SELECT status, COUNT(1) FROM <sys_vqueue_entry_status (V2) | sys_vqueues (V1)> WHERE stage = 'inbox' [AND scope IN (…), V2 | AND id IN (SELECT id FROM sys_vqueue_meta WHERE <filters> AND num_inbox > 0 LIMIT 100000)] GROUP BY status [sampled, unless the sys_vqueue_meta subquery runs on entries without target columns: FROM (… [AND scope IN (…), V2] LIMIT 1000000)]",
    tables: ['sys_vqueues', 'sys_vqueue_entry_status', 'sys_vqueue_meta'],
  },
  'invocations-v2/summary-vqueue-meta': {
    description:
      'Aggregate stage counts per service from VQueue metadata for the invocations summary.',
    shape:
      'SELECT service_name, SUM(num_inbox), SUM(num_running), SUM(num_suspended), SUM(num_paused) [, SUM(num_finished)] FROM sys_vqueue_meta WHERE <activity/filters> GROUP BY service_name',
    tables: ['sys_vqueue_meta'],
  },
  'invocations-v2/vqueue-status-by-ids': {
    description:
      'Hydrate the VQueue status overlay for the invocation rows being listed.',
    shape:
      'SELECT <status columns> FROM sys_vqueue_entry_status WHERE entry_id IN (…) [AND <filters>] [ORDER BY <sort> NULLS LAST]',
    tables: ['sys_vqueue_entry_status'],
  },
  'limits/counters-page': {
    description:
      'List limit counters (filtered, sorted, paginated) for the Flow Control Counters table.',
    shape:
      'SELECT <counter columns> FROM sys_user_limits [WHERE rule_pattern = ? | rule_pattern IS NOT NULL | <filters> | <search ILIKE> | <counter cursor>] ORDER BY <multi-key sort> LIMIT ≤1001',
    tables: ['sys_user_limits'],
  },
  'limits/rules-counter-stats': {
    description:
      'Aggregate limit-counter totals and backlogged counts per listed rule (Rules table).',
    shape:
      'SELECT rule_pattern, COUNT(*), SUM(CASE WHEN num_waiters > 0) FROM sys_user_limits WHERE rule_pattern IN (…) GROUP BY rule_pattern',
    tables: ['sys_user_limits'],
  },
  'limits/rules-page': {
    description:
      'List limit rules (sorted, paginated) for the Flow Control Rules table.',
    shape:
      'SELECT <rule columns> FROM sys_rules [WHERE pattern = ? | <pattern cursor>] ORDER BY pattern ASC|DESC LIMIT ≤1001',
    tables: ['sys_rules'],
  },
  'state/entries-page': {
    description:
      'Load one page of a state object’s entries (keyset-paginated) for the state entries table.',
    shape:
      'SELECT key, value_length, CASE value_length <= 64KiB THEN value END FROM state WHERE service_name = ? AND service_key = ? AND scope … [AND key > cursor] ORDER BY key LIMIT ≤1001',
    tables: ['state'],
  },
  'state/get': {
    description:
      'Fetch the complete K/V state of one service key for the state editor and lazy value popovers.',
    shape:
      'SELECT key, value FROM state WHERE service_name = ? AND service_key = ? AND scope … [AND key IN (…)]',
    tables: ['state'],
  },
  'state/object-size': {
    description:
      'Count the state keys and total stored bytes of one state object for the virtual object and workflow stats cards.',
    shape:
      'SELECT COUNT(*), SUM(value_length) FROM state WHERE service_name = ? AND service_key = ? AND scope …',
    tables: ['state'],
  },
  'state/objects': {
    description:
      'Find the state objects (keys/scopes) of a service matching the current filters for the State page.',
    shape:
      'SELECT DISTINCT service_key, scope FROM state WHERE <filters> LIMIT 301',
    tables: ['state'],
  },
  'state/preview': {
    description:
      'Fetch a bounded preview of small state values for the visible page of state objects.',
    shape:
      'SELECT service_key, scope, key, value_length, value FROM state WHERE service_name = ? AND service_key IN (…) AND scope … AND value_length <= 2048 LIMIT 1500',
    tables: ['state'],
  },
  'state/storage-size': {
    description:
      'Aggregate stored K/V state size per service for the storage breakdown.',
    shape:
      'SELECT service_name, SUM(value_length) FROM state GROUP BY service_name ORDER BY service_name',
    tables: ['state'],
  },
  'stats/deployments': {
    description:
      'Read entry counts per deployment, service, stage, and status from the deployment stats table.',
    shape:
      'SELECT deployment_id, service_name, stage, status, num_entries FROM sys_deployment_stats WHERE deployment_id IN (…) [AND <service filters>]',
    tables: ['sys_deployment_stats'],
  },
  'stats/scope-inbox': {
    description:
      'Add up the invocations of selected services in one scope per stage and status from the scope stats table, for the issues on a scoped Overview.',
    shape:
      "SELECT stage, status, SUM(num_entries) FROM sys_scope_stats WHERE scope = ? AND service_name IN (…) AND kind = 'invocation' GROUP BY stage, status",
    tables: ['sys_scope_stats'],
  },
  'stats/scope-services': {
    description:
      'Add up invocations per service, handler, stage, and status from the scope stats table, for a filter on one scope.',
    shape:
      "SELECT service_name, handler, stage, status, SUM(num_entries) FROM sys_scope_stats WHERE scope = ? [AND <service/handler filters>] AND kind = 'invocation' GROUP BY service_name, handler, stage, status",
    tables: ['sys_scope_stats'],
  },
  'stats/scopes': {
    description:
      'List the scopes with their number of not completed invocations from the scope stats table, for the scope switcher.',
    shape:
      "SELECT scope, SUM(CASE WHEN stage IN (…) THEN num_entries ELSE 0 END) FROM sys_scope_stats WHERE kind = 'invocation' GROUP BY scope ORDER BY 2 DESC, scope LIMIT 1001",
    tables: ['sys_scope_stats'],
  },
  'stats/services': {
    description:
      'Read entry counts per service, handler, stage, and status from the service stats table.',
    shape:
      'SELECT service_name, handler, kind, stage, status, num_entries FROM sys_service_stats [WHERE <service/handler filters>]',
    tables: ['sys_service_stats'],
  },
  'stats/virtual-objects': {
    description:
      'Add up entries per service, handler, stage, and status from the virtual object stats table, for a virtual object type filter.',
    shape:
      'SELECT service_name, handler, kind, stage, status, SUM(num_entries) FROM sys_virtual_object_stats [WHERE <service/scope/key/handler filters>] GROUP BY service_name, handler, kind, stage, status',
    tables: ['sys_virtual_object_stats'],
  },
  'vqueues/scopes': {
    description:
      'List the scopes with their number of not completed invocations from VQueue metadata, for the scope switcher. Reads every VQueue, so it runs only when the switcher opens. Used without the scope stats table.',
    shape:
      'SELECT scope, SUM(<num_* of live stages>) FROM sys_vqueue_meta WHERE scope IS NOT NULL GROUP BY scope ORDER BY 2 DESC, scope LIMIT 1001',
    tables: ['sys_vqueue_meta'],
  },
  'virtual-objects/queues': {
    description:
      'List one page of Virtual Objects with their status and inbox size from VQueue metadata (Virtual Objects list). Reads each VQueue once. A lock holder that waits in the inbox, because it backs off or waits to resume, makes the status Backing off or Queued and doesn’t count in the inbox. It comes from a join with the inbox entries that hold a lock, one row per VQueue. An invocation keeps the lock from its first attempt until it ends, so a holder never waits while another invocation of the object runs, is suspended or is paused: the Idle, Running, Suspended and Paused filters need no join. DataFusion 55 (Restate 1.8.0 and 1.8.1) can’t run IN (SELECT …) inside a CASE. A hash join keeps one side in memory. Restate tells the planner that sys_vqueue_meta is small and sys_vqueues is large, so V1 would keep every VQueue (216 MB for 1.5 million) and fail with a few reads at the same time. On V1, UNION ALL with an empty UNNEST adds no rows but makes the size of the VQueue side unknown. The planner then keeps the left side, the lock holders: 0.3 MB for 3,000 and 25 MB for 303,000. V2 keeps them anyway, and the UNION ALL would make it 10–25% slower. A VQueue with a limit key comes first: then an instance can have several, and `virtual-objects/instances` lists them instead. Above 50 scope groups the list uses (scope, lock_name) IN (…) and checks unscoped names separately. This keeps long OR chains from overflowing the DataFusion planner’s stack. A list of more than 1,000 names is inside a CASE, because planning a long IN list as point reads takes longer than reading the table. Text filters use LOWER(…) LIKE, because ILIKE takes about three times as long.',
    shape:
      "SELECT * FROM (SELECT lock_name, scope, CASE <status rank from num_* and holder_backs_off>, num_inbox - <1 if holder_queue_id IS NOT NULL>, last_enqueued_at, limit_key FROM (SELECT <id (V1) | vqueue_id (V2)> AS holder_queue_id, MAX(<1 if backing off>) AS holder_backs_off FROM <sys_vqueues (V1) | sys_vqueue_entry_status (V2)> WHERE stage = 'inbox' AND has_lock = true [AND target_service_name IN (…)] GROUP BY <queue id>) RIGHT JOIN (SELECT lock_name, scope, id, limit_key, last_enqueued_at, num_* FROM sys_vqueue_meta WHERE service_name IN (…) AND lock_name IS NOT NULL AND <some num_* > 0> [AND <scope and lock_name list> | CASE WHEN <scope and lock_name list> THEN 1 ELSE 0 END = 1] [AND <filters>] [UNION ALL SELECT NULL, … FROM (SELECT UNNEST(RANGE(0))) (V1)]) ON holder_queue_id = id | with status idle, running, suspended or paused: SELECT … FROM sys_vqueue_meta WHERE <the same>) [WHERE limit_key IS NOT NULL OR ([status_rank = ?] [AND <cursor>])] ORDER BY limit_key IS NULL, last_enqueued_at|inbox ASC|DESC NULLS LAST, lock_name, scope LIMIT 251 | 1000 with more than 5,000 state filter matches",
    tables: ['sys_vqueue_meta', 'sys_vqueues', 'sys_vqueue_entry_status'],
  },
  'virtual-objects/instances': {
    description:
      'List one page of Virtual Objects when some have several VQueues because of limit keys, or when state filters match more than 5,000 objects but few of the first ones (Virtual Objects list). Only scoped Virtual Objects can have several VQueues, so the others need no GROUP BY.',
    shape:
      "SELECT * FROM (SELECT lock_name, scope, CASE <status rank from num_* and holder_backs_off>, num_inbox - <1 if holder_queue_id IS NOT NULL>, last_enqueued_at FROM <lock holders> RIGHT JOIN <VQueues, both as in virtual-objects/queues> WHERE scope IS NULL UNION ALL SELECT lock_name, scope, MAX(status_rank), SUM(inbox), MAX(last_enqueued_at) FROM <the same> WHERE scope IS NOT NULL GROUP BY lock_name, scope | with state filters: SELECT … FROM (SELECT lock_name, scope, CASE <status rank from num_* and holder_backs_off>, num_inbox - <1 if holder_queue_id IS NOT NULL>, last_enqueued_at FROM <the same> UNION ALL SELECT concat(service_name, '/', service_key), scope, 0, … FROM state WHERE service_name IN (…) AND <any state filter> [AND <filters>]) GROUP BY lock_name, scope HAVING <has a VQueue and matches every filter>) [WHERE [status_rank = ?] [AND <cursor>]] ORDER BY last_enqueued_at|inbox ASC|DESC NULLS LAST, lock_name, scope LIMIT 251",
    tables: [
      'sys_vqueue_meta',
      'sys_vqueues',
      'sys_vqueue_entry_status',
      'state',
    ],
  },
  'virtual-objects/inbox-count': {
    description:
      'List a virtual object’s VQueues with inbox entries for the Inbox panel. Their sizes add up to its count, and its batch actions select only invocations from these VQueues.',
    shape:
      'SELECT id, limit_key, num_inbox FROM sys_vqueue_meta WHERE service_name = ? AND lock_name = ? AND scope … AND num_inbox > 0',
    tables: ['sys_vqueue_meta'],
  },
  'virtual-objects/lock': {
    description:
      'Read the current holder of a virtual object’s exclusive lock.',
    shape:
      'SELECT acquired_by, acquired_at FROM sys_locks WHERE lock_name = ? AND scope … AND acquired_by IS NOT NULL LIMIT 1',
    tables: ['sys_locks'],
  },
  'virtual-objects/lock-holder-handlers': {
    description:
      'Look up the handler names of the invocations that hold the locks of the listed Virtual Objects.',
    shape:
      'SELECT id, target_handler_name FROM sys_invocation_status WHERE id IN (…)',
    tables: ['sys_invocation_status'],
  },
  'virtual-objects/lock-holders': {
    description:
      'Find which invocations hold the locks of the listed Virtual Objects. Uses the same scope and lock name lookup as virtual-objects/queues.',
    shape:
      'SELECT lock_name, scope, acquired_by FROM sys_locks WHERE acquired_by IS NOT NULL AND <scope and lock_name list>',
    tables: ['sys_locks'],
  },
  'virtual-objects/objects-with-state': {
    description:
      'Find up to 5,001 objects that have state and match the filters. With at most 5,000, the Virtual Objects list looks up their VQueues by name.',
    shape:
      "SELECT lock_name, scope FROM (SELECT concat(service_name, '/', service_key) AS lock_name, scope FROM state WHERE service_name IN (…) [AND <any state filter>] [AND <cursor>] [AND <filters>]) GROUP BY lock_name, scope [HAVING <matches every filter>] LIMIT 5001",
    tables: ['state'],
  },
  'virtual-objects/sample-with-state': {
    description:
      'Find which of the first 1,000 Virtual Objects match the state filters (Virtual Objects list). Used when more than 5,000 objects match: then a page often fits in this sample. Above 50 scope and service groups it matches pairs of scope and full object name, with a separate check for unscoped names.',
    shape:
      "SELECT lock_name, scope FROM (SELECT concat(service_name, '/', service_key) AS lock_name, scope FROM state WHERE service_name IN (…) AND <any state filter> AND <scope and service_key groups | service_key IN (…) and scope and object name pairs> [AND <filters>]) GROUP BY lock_name, scope [HAVING <matches every filter>]",
    tables: ['state'],
  },
  'virtual-objects/first-objects-with-state': {
    description:
      'List the first objects that have state, when the Virtual Objects list already knows every object with a VQueue. Reads as many more as it knows, because it removes those.',
    shape:
      "SELECT lock_name, scope FROM (SELECT concat(service_name, '/', service_key) AS lock_name, scope FROM state WHERE service_name IN (…) [AND <any state filter>] [AND <filters>]) GROUP BY lock_name, scope [HAVING <matches every filter>] ORDER BY lock_name, scope LIMIT <251 to 501>",
    tables: ['state'],
  },
  'virtual-objects/retained-objects': {
    description:
      'Find which of up to 5,000 objects with state have a VQueue using the same scope and lock name lookup as virtual-objects/queues. The others are past retention (Virtual Objects list).',
    shape:
      'SELECT lock_name, scope FROM sys_vqueue_meta WHERE <some num_* > 0> AND <scope and lock_name list> | CASE WHEN <scope and lock_name list> THEN 1 ELSE 0 END = 1',
    tables: ['sys_vqueue_meta'],
  },
  'virtual-objects/past-retention': {
    description:
      'List one page of the objects that have state but no VQueue, because none of their exclusive invocations is retained (Virtual Objects list). Runs only with more than 5,000 objects with state and without knowing which have a VQueue. GROUP BY instead of an anti-join, because it can spill to disk.',
    shape:
      "SELECT lock_name, scope FROM (SELECT lock_name, scope FROM sys_vqueue_meta WHERE service_name IN (…) AND lock_name IS NOT NULL AND <some num_* > 0> [AND <cursor>] [AND <filters>] UNION ALL SELECT concat(service_name, '/', service_key), scope FROM state WHERE service_name IN (…) [AND <any state filter>] [AND <cursor>] [AND <filters>]) GROUP BY lock_name, scope HAVING <no VQueue and matches every filter> ORDER BY lock_name, scope LIMIT 251",
    tables: ['state', 'sys_vqueue_meta'],
  },
  'virtual-objects/recent-invocation-ids': {
    description:
      'Select the most recent invocation ids targeting a virtual object key for its Invocations panel.',
    shape:
      "SELECT id FROM sys_invocation_status WHERE target_service_ty = 'virtual_object' AND target_service_name = ? AND target_service_key = ? AND scope … ORDER BY created_at DESC NULLS LAST LIMIT 51",
    tables: ['sys_invocation_status'],
  },
  'virtual-objects/scoped-inbox-entries': {
    description:
      'Read the earliest inbox entries across a scoped virtual object’s VQueues.',
    shape:
      "SELECT <entry columns> FROM <sys_vqueue_entry_status (V2) | sys_vqueues (V1)> WHERE id IN (SELECT id FROM sys_vqueue_meta WHERE service_name = ? AND lock_name = ? AND scope = ? AND num_inbox > 0 LIMIT 250) AND stage = 'inbox' ORDER BY has_lock DESC, run_at ASC NULLS LAST, sequence_number ASC LIMIT 26",
    tables: ['sys_vqueues', 'sys_vqueue_entry_status', 'sys_vqueue_meta'],
  },
  'virtual-objects/stats-oldest-inboxed': {
    description:
      'Find the oldest inbox entry timestamp across the object’s VQueues for the Stats card.',
    shape:
      "SELECT MIN(transitioned_at) FROM <sys_vqueue_entry_status (V2) | sys_vqueues (V1)> WHERE id IN (SELECT id FROM sys_vqueue_meta WHERE service_name = ? AND lock_name = ? AND scope … AND num_inbox > 0) AND stage = 'inbox'",
    tables: ['sys_vqueues', 'sys_vqueue_entry_status', 'sys_vqueue_meta'],
  },
  'virtual-objects/stats-vqueue-meta': {
    description:
      'Summarize a virtual object’s VQueue inbox duration range, contributing queue count, current inbox count, and latest enqueue time.',
    shape:
      'SELECT COUNT(last_attempt_at), MIN(CASE WHEN last_attempt_at IS NOT NULL THEN avg_inbox_duration END), MAX(CASE WHEN last_attempt_at IS NOT NULL THEN avg_inbox_duration END), SUM(num_inbox), MAX(last_enqueued_at) FROM sys_vqueue_meta WHERE service_name = ? AND lock_name = ? AND scope …',
    tables: ['sys_vqueue_meta'],
  },
  'virtual-objects/vqueue-id-lookup': {
    description:
      'Resolve the VQueue id backing a virtual object before reading its inbox.',
    shape:
      'SELECT id FROM sys_vqueue_meta WHERE service_name = ? AND lock_name = ? AND scope … LIMIT 1',
    tables: ['sys_vqueue_meta'],
  },
  'vqueues/entry-details': {
    description:
      'Hydrate VQueue entry status details for the queue entries being displayed (inbox and lock views).',
    shape:
      "SELECT <status columns> FROM sys_vqueue_entry_status WHERE entry_id IN (…) [AND stage <> 'finished']",
    tables: ['sys_vqueue_entry_status'],
  },
  'vqueues/entry-statuses': {
    description:
      'Hydrate the VQueue scheduling status of the invocations shown in tables and details.',
    shape:
      'SELECT <status columns> FROM sys_vqueue_entry_status WHERE entry_id IN (…)',
    tables: ['sys_vqueue_entry_status'],
  },
  'vqueues/focus-entry': {
    description:
      'Read the focused entry’s VQueue status and block durations, once per invocation page for both its status and the VQueue snapshot.',
    shape:
      'SELECT <status + block-duration columns> FROM sys_vqueue_entry_status WHERE entry_id = ?',
    tables: ['sys_vqueue_entry_status'],
  },
  'vqueues/focus-entry-position': {
    description:
      'Compute the focused entry’s position within the VQueue inbox order.',
    shape:
      "SELECT position FROM (SELECT entry_id, ROW_NUMBER() OVER (ORDER BY has_lock DESC, run_at, sequence_number, entry_id) FROM <sys_vqueue_entry_status (V2) | sys_vqueues (V1)> WHERE id = ? AND stage = 'inbox') WHERE entry_id = ?",
    tables: ['sys_vqueues', 'sys_vqueue_entry_status'],
  },
  'vqueues/inbox-entries': {
    description:
      'Read the first page of a VQueue’s inbox-stage entries in queue order.',
    shape:
      "SELECT <entry columns> FROM <sys_vqueue_entry_status (V2) | sys_vqueues (V1)> WHERE id = ? AND stage = 'inbox' LIMIT 26",
    tables: ['sys_vqueues', 'sys_vqueue_entry_status'],
  },
  'vqueues/landing-top-up': {
    description:
      'Top up the VQueues landing view with idle-but-recent or paused queues.',
    shape:
      'SELECT <meta columns> FROM sys_vqueue_meta WHERE <unfinished sum> = 0 AND (queue_is_paused OR GREATEST(<activity timestamps>) > now() - 24h) LIMIT ≤251',
    tables: ['sys_vqueue_meta'],
  },
  'vqueues/list-page': {
    description:
      'List VQueues matching the current filters and sort for the VQueues table.',
    shape:
      'SELECT <meta columns> FROM sys_vqueue_meta [WHERE <filters> | <id cursor>] [ORDER BY <multi-key sort> NULLS LAST] LIMIT ≤251',
    tables: ['sys_vqueue_meta'],
  },
  'vqueues/metadata-by-ids': {
    description:
      'Read VQueue metadata for IDs from V1 workload discovery or the busy VQueue index.',
    shape:
      'SELECT <meta columns> FROM sys_vqueue_meta WHERE id IN (…) [ORDER BY <unfinished sum> DESC, …]',
    tables: ['sys_vqueue_meta'],
  },
  'vqueues/scheduler-states': {
    description:
      'Fetch scheduler status (blocked reasons, head entry) for the listed VQueues.',
    shape: 'SELECT <scheduler columns> FROM sys_scheduler WHERE id IN (…)',
    tables: ['sys_scheduler'],
  },
  'vqueues/snapshot-meta': {
    description:
      'Read a VQueue’s metadata (counts, stage averages, activity) for the VQueue details snapshot.',
    shape: 'SELECT <meta columns> FROM sys_vqueue_meta WHERE id = ?',
    tables: ['sys_vqueue_meta'],
  },
  'vqueues/snapshot-scheduler': {
    description:
      'Read a VQueue’s scheduler state (blocked reasons, head entry id) for the details snapshot.',
    shape: 'SELECT <scheduler columns> FROM sys_scheduler WHERE id = ?',
    tables: ['sys_scheduler'],
  },
  'vqueues/snapshot-head': {
    description:
      'Point-read the status of the VQueue’s head entry, after the scheduler names it, for the details snapshot.',
    shape:
      'SELECT <head entry status columns> FROM sys_vqueue_entry_status WHERE entry_id = ?',
    tables: ['sys_vqueue_entry_status'],
  },
  'vqueues/stage-entries': {
    description:
      'Fetch one stage’s entries (Inbox, Running, …) for the VQueue details tabs, in queue order. The order comes from the stage index, so select only columns it holds: on V2 one more column, such as deployment, returns 25 arbitrary entries. vqueues/entry-details reads the rest.',
    shape:
      'SELECT <entry columns> FROM <sys_vqueue_entry_status (V2) | sys_vqueues (V1)> WHERE id = ? AND stage = ? LIMIT 26',
    tables: ['sys_vqueues', 'sys_vqueue_entry_status'],
  },
  'vqueues/workload-discovery': {
    description:
      'Rank busy VQueues for the default landing view and return their metadata on V2.',
    shape:
      "V2: WITH busy AS (SELECT id, <unfinished sum> AS workload FROM sys_vqueue_meta WHERE <unfinished sum> > 0 ORDER BY workload DESC LIMIT ≤251) SELECT <meta columns> FROM sys_vqueue_meta JOIN busy USING (id) ORDER BY busy.workload DESC, …; V1: SELECT id, COUNT(*) AS workload FROM sys_vqueues WHERE stage IN ('inbox', 'running', 'suspended', 'paused') GROUP BY id ORDER BY workload DESC LIMIT ≤251",
    tables: ['sys_vqueue_meta', 'sys_vqueues'],
  },
  'workflows/last-interaction': {
    description:
      'Find the latest non-run interaction with a workflow run for its stats card.',
    shape:
      "SELECT MAX(created_at) FROM sys_invocation_status WHERE target_service_name = ? AND target_service_ty = 'workflow' AND target_service_key = ? AND target_handler_name <> ? AND scope …",
    tables: ['sys_invocation_status'],
  },
  'workflows/pending-promises': {
    description:
      'Count a workflow run’s pending durable promises for its stats card.',
    shape:
      'SELECT COUNT(*) FROM sys_promise WHERE service_name = ? AND service_key = ? AND scope … AND completed = false',
    tables: ['sys_promise'],
  },
  'workflows/interactions': {
    description:
      'Select recent retained interactions with a workflow run for its details page.',
    shape:
      "SELECT id FROM sys_invocation_status WHERE target_service_name = ? AND target_service_ty = 'workflow' AND target_service_key = ? AND target_handler_name <> ? AND scope … ORDER BY created_at DESC NULLS LAST LIMIT 51",
    tables: ['sys_invocation_status'],
  },
  'workflows/run-invocation-lookup': {
    description: 'Resolve the invocation id of a workflow run’s run handler.',
    shape:
      "SELECT id FROM sys_invocation_status WHERE target_service_name = ? AND target_service_ty = 'workflow' AND target_service_key = ? AND target_handler_name = ? AND scope … LIMIT 1",
    tables: ['sys_invocation_status'],
  },
  'workflows/run-stage': {
    description:
      'Read the run invocation’s VQueue stage and timing for the workflow stats card.',
    shape:
      'SELECT stage, transitioned_at, first_attempt_at, first_runnable_at FROM sys_vqueue_entry_status WHERE entry_id = ? LIMIT 1',
    tables: ['sys_vqueue_entry_status'],
  },
} as const satisfies Record<string, QueryDefinition>;

export type QueryId = keyof typeof QUERY_DEFINITIONS;
