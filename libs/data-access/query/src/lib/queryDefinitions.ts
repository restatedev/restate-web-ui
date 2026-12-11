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
      "WITH active AS (SELECT deployment_id FROM sys_service WHERE deployment_id IS NOT NULL UNION SELECT deployment FROM <sys_vqueue_entry_status (V2) | sys_vqueues (V1)> WHERE stage != 'finished') SELECT id FROM sys_deployment EXCEPT SELECT id FROM active",
    tables: [
      'sys_deployment',
      'sys_service',
      'sys_vqueues',
      'sys_vqueue_entry_status',
    ],
  },
  'deployments/drained-from-stats': {
    description:
      'Identify deployments no longer referenced by any service or unfinished entry, using the deployment stats table.',
    shape:
      "WITH active AS (SELECT deployment_id FROM sys_service WHERE deployment_id IS NOT NULL UNION SELECT deployment_id FROM sys_deployment_stats WHERE stage IN ('inbox', 'running', 'suspended', 'paused')) SELECT id FROM sys_deployment EXCEPT SELECT id FROM active",
    tables: ['sys_deployment', 'sys_service', 'sys_deployment_stats'],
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
      'SELECT <event columns> FROM sys_journal_events WHERE id = ? ORDER BY appended_at',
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
      'Select coarse invocation candidates for the invocations list when VQueue-owned statuses cannot be resolved from one source.',
    shape:
      'SELECT id[, <sort>] FROM sys_invocation_status WHERE status IN (…) [AND <filters>] [AND <sort> <=|>= ?] [ORDER BY <sort> NULLS LAST] LIMIT ≤1000 [sampled: FROM (… LIMIT 1000000)]',
    tables: ['sys_invocation_status'],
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
      'Select terminal-status invocation candidates from the status table within a VQueue-planned invocations list.',
    shape:
      'SELECT id[, <sort>] FROM sys_invocation_status WHERE <status predicate> [AND <filters>] [AND <sort> <=|>= ?] [ORDER BY <sort> NULLS LAST] LIMIT ≤1000 [sampled: FROM (… LIMIT 1000000)]',
    tables: ['sys_invocation_status'],
  },
  'invocations-v2/candidates-from-vqueue-meta': {
    description:
      'Select invocation candidates for the invocations list from VQueues bounded by queue-level metadata filters.',
    shape:
      'SELECT entry_id[, <sort>] FROM <sys_vqueue_entry_status (V2) | sys_vqueues (V1)> WHERE id IN (SELECT id FROM sys_vqueue_meta WHERE <queue filters> LIMIT 100000) [AND <stage/status>] [AND <sort> <=|>= ?] [ORDER BY <sort> NULLS LAST] LIMIT ≤1000 [sampled, entries with target columns: FROM (… LIMIT 1000000)]',
    tables: ['sys_vqueues', 'sys_vqueue_entry_status', 'sys_vqueue_meta'],
  },
  'invocations-v2/candidates-from-vqueues': {
    description:
      'Select invocation candidates for the invocations list directly from VQueue entries (preferred source).',
    shape:
      'SELECT entry_id[, <sort>] FROM <sys_vqueue_entry_status (V2) | sys_vqueues (V1)> [WHERE <stage/status> AND <filters> [AND entry_id IN (SELECT id FROM sys_invocation_status WHERE <filters only it has> LIMIT 100000)] [AND <sort> <=|>= ?]] [ORDER BY <sort> NULLS LAST] LIMIT ≤1000 [sampled: FROM (… LIMIT 1000000)]',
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
      'Count invocations matching the current filters, using queue metadata to narrow the VQueues scanned.',
    shape:
      'SELECT COUNT(1) FROM <sys_vqueue_entry_status (V2) | sys_vqueues (V1)> WHERE id IN (SELECT id FROM sys_vqueue_meta WHERE <queue filters> [LIMIT 100000, sampled request on entries without target columns]) [AND <stage/status>] [sampled, entries with target columns: FROM (… LIMIT 1000000)]',
    tables: ['sys_vqueues', 'sys_vqueue_entry_status', 'sys_vqueue_meta'],
  },
  'invocations-v2/count-from-vqueues': {
    description:
      'Count invocations matching the current filters directly from VQueue entries.',
    shape:
      'SELECT COUNT(1) FROM <sys_vqueue_entry_status (V2) | sys_vqueues (V1)> [WHERE <stage/status> AND <filters> [AND entry_id IN (SELECT id FROM sys_invocation_status WHERE <filters only it has> LIMIT 100000)]] [sampled: FROM (… LIMIT 1000000)]',
    tables: ['sys_vqueues', 'sys_vqueue_entry_status', 'sys_invocation_status'],
  },
  'invocations-v2/finished-breakdown-from-vqueues': {
    description:
      'Break down finished invocation outcomes from VQueue entries for the Completed facet.',
    shape:
      "SELECT status, COUNT(1) FROM <sys_vqueue_entry_status (V2) | sys_vqueues (V1)> WHERE stage = 'finished' [AND transitioned_at >= ? AND < ?] GROUP BY status [sampled: FROM (… LIMIT 1000000)]",
    tables: ['sys_vqueues', 'sys_vqueue_entry_status'],
  },
  'invocations-v2/completed-timeline-from-vqueues': {
    description:
      'Count entries that completed per time bucket and outcome for the Completed chart on Overview, and per service for its By service view, in one read of the window. Overview sends it only on V2 with entry indexes, where the window reads the status transition index.',
    shape:
      "SELECT date_bin(INTERVAL ?, transitioned_at, TIMESTAMP ?), target_service_name, status, COUNT(1) FROM sys_vqueue_entry_status WHERE stage = 'finished' AND transitioned_at >= ? GROUP BY GROUPING SETS ((date_bin(…), status), (target_service_name, status))",
    tables: ['sys_vqueue_entry_status'],
  },
  'invocations-v2/waiting-by-service': {
    description:
      'Count due inbox entries, how many became due in the last hour and the time the longest-waiting one became due, per service, for the Problems card and the Due now and Oldest wait columns on Overview (V2 with entry indexes). Reads the whole inbox.',
    shape:
      "SELECT target_service_name, COUNT(1), SUM(CASE WHEN <due at> >= ? THEN 1 ELSE 0 END), MIN(CASE WHEN next_at > transitioned_at THEN next_at ELSE transitioned_at END) FROM sys_vqueue_entry_status WHERE stage = 'inbox' AND next_at <= ? GROUP BY target_service_name",
    tables: ['sys_vqueue_entry_status'],
  },
  'invocations-v2/attention-problems': {
    description:
      'Count paused invocations and inbox invocations backing off after a failure, per service and handler, with the oldest creation time, how many were created in the last hour and the smallest invocation id as a stable error sample for rows without a change in the last hour, for the Problems card on Overview. The status reads the status-and-creation index, so the cost follows the number of problems, not everything kept.',
    shape:
      "SELECT target_service_name, target_handler_name, status, COUNT(1), MIN(created_at), MIN(entry_id), SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END) FROM sys_vqueue_entry_status WHERE status IN ('paused', 'backing-off') GROUP BY target_service_name, target_handler_name, status",
    tables: ['sys_vqueue_entry_status'],
  },
  'invocations-v2/attention-paused-since': {
    description:
      'Find when the first paused invocation of each service and handler paused, for the Since column of the Problems card on Overview. Reads the paused entries of the status transition index; a separate read, because asking the problems read for transitioned_at too turns its index read into a table scan.',
    shape:
      "SELECT target_service_name, target_handler_name, MIN(transitioned_at) FROM sys_vqueue_entry_status WHERE status = 'paused' GROUP BY target_service_name, target_handler_name",
    tables: ['sys_vqueue_entry_status'],
  },
  'invocations-v2/attention-recent-samples': {
    description:
      'Count the invocations that paused or started backing off in the last hour, and pick the latest of them, per service, handler and status, as the error sample of each Problems row. The time bound keeps the read to the last hour of the status transition index.',
    shape:
      "SELECT target_service_name, target_handler_name, status, COUNT(1), first_value(entry_id ORDER BY transitioned_at DESC) FROM sys_vqueue_entry_status WHERE status IN ('paused', 'backing-off') AND transitioned_at >= ? GROUP BY target_service_name, target_handler_name, status",
    tables: ['sys_vqueue_entry_status'],
  },
  'invocations-v2/attention-running': {
    description:
      'Count running invocations that failed attempts and never suspended or paused, and the other ones running for 15 minutes or more, per service and handler, for the Problems card on Overview. Reads only the running stage.',
    shape:
      "SELECT target_service_name, target_handler_name, SUM(CASE WHEN num_errors > 0 AND num_suspensions = 0 AND num_pauses = 0 …), MIN(CASE WHEN <retried> THEN created_at END), MAX(CASE WHEN <retried> THEN entry_id END), SUM(CASE WHEN NOT (<retried>) AND transitioned_at <= ? …), MIN(CASE WHEN NOT (<retried>) THEN transitioned_at END) FROM sys_vqueue_entry_status WHERE stage = 'running' GROUP BY target_service_name, target_handler_name",
    tables: ['sys_vqueue_entry_status'],
  },
  'invocations-v2/attention-recent-completions': {
    description:
      'Count the completions of the last hour per service, handler and outcome, with the latest of each, to find handlers failing more than usual for the Problems card. Reads the last hour of the status transition index.',
    shape:
      "SELECT target_service_name, target_handler_name, status, COUNT(1), first_value(entry_id ORDER BY transitioned_at DESC) FROM sys_vqueue_entry_status WHERE stage = 'finished' AND transitioned_at >= ? GROUP BY target_service_name, target_handler_name, status",
    tables: ['sys_vqueue_entry_status'],
  },
  'invocations-v2/attention-kept-completions': {
    description:
      'Count the kept completions per service, handler and outcome from the service stats, as the usual failure rate that the Problems card compares the last hour with.',
    shape:
      "SELECT service_name, handler, status, SUM(num_entries) FROM sys_service_stats WHERE stage = 'finished' GROUP BY service_name, handler, status",
    tables: ['sys_service_stats'],
  },
  'invocations-v2/attention-pinned-deployments': {
    description:
      'Count live invocations per deployment, service and status from the deployment stats, so the Problems card can find the ones pinned to a deployment that is no longer registered.',
    shape:
      "SELECT deployment_id, service_name, status, SUM(num_entries) FROM sys_deployment_stats WHERE stage IN ('inbox', 'running', 'suspended', 'paused') GROUP BY deployment_id, service_name, status",
    tables: ['sys_deployment_stats'],
  },
  'invocations-v2/attention-pinned-problems': {
    description:
      'Count the paused and backing-off invocations pinned to deleted deployments per service, handler and status, so the Problems card counts each of them once. Runs only when the deployment stats show some. Scans the paused and backing-off entries: the status index does not hold the deployment.',
    shape:
      "SELECT target_service_name, target_handler_name, status, COUNT(1) FROM sys_vqueue_entry_status WHERE status IN ('paused', 'backing-off') AND deployment IN (…) GROUP BY target_service_name, target_handler_name, status",
    tables: ['sys_vqueue_entry_status'],
  },
  'invocations-v2/attention-error-times': {
    description:
      'Find when one invocation per Problems row last recorded a pause or retry error. Reads only times, since a long-retrying invocation can keep tens of thousands of error events.',
    shape:
      "SELECT id, MAX(appended_at) FROM sys_journal_events WHERE id IN (…) AND event_type IN ('Paused', 'TransientError') GROUP BY id",
    tables: ['sys_journal_events'],
  },
  'invocations-v2/attention-failures': {
    description:
      'Read the failure of one recently failed invocation per Problems row, by id.',
    shape:
      'SELECT id, completion_failure, completion_failure_code, completed_at FROM sys_invocation_status WHERE id IN (…)',
    tables: ['sys_invocation_status'],
  },
  'invocations-v2/attention-errors': {
    description:
      'Read the latest pause or retry error of one invocation per Problems row, by the times found first.',
    shape:
      "SELECT id, event_type, appended_at, event_json FROM sys_journal_events WHERE id IN (…) AND event_type IN ('Paused', 'TransientError') AND appended_at IN (…)",
    tables: ['sys_journal_events'],
  },
  'invocations-v2/blocked-queues': {
    description:
      'Read up to 10,000 blocked queues and what holds them, for the reasons in the Problems card on Overview.',
    shape:
      "SELECT id, blocked_on, num_inbox, blocked_on_json FROM sys_scheduler WHERE status = 'blocked' LIMIT 10000",
    tables: ['sys_scheduler'],
  },
  'invocations-v2/lock-holders': {
    description:
      'Find the holder of each lock that blocked queues wait for, so the Problems card can name the invocations that have held one for 5 minutes or more.',
    shape:
      'SELECT scope, lock_name, acquired_at, acquired_by FROM sys_locks WHERE lock_name IN (…)',
    tables: ['sys_locks'],
  },
  'invocations-v2/lock-holder-entries': {
    description:
      'Read the service, handler and status of the invocations that have held those locks for 5 minutes or more, by id.',
    shape:
      'SELECT entry_id, target_service_name, target_handler_name, status FROM sys_vqueue_entry_status WHERE entry_id IN (…)',
    tables: ['sys_vqueue_entry_status'],
  },
  'invocations-v2/blocked-queue-services': {
    description:
      'Name the service of each blocked queue, so the Problems card can group the reasons by service.',
    shape: 'SELECT id, service_name FROM sys_vqueue_meta WHERE id IN (…)',
    tables: ['sys_vqueue_meta'],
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
      "SELECT status, COUNT(1) FROM <sys_vqueue_entry_status (V2) | sys_vqueues (V1)> WHERE stage = 'inbox' AND (target_service_name IN (…) | id IN (SELECT id FROM sys_vqueue_meta WHERE service_name IN (…) AND num_inbox > 0 LIMIT 100000), without target columns) GROUP BY status",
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
      'SELECT stage, status [, target_service_name], COUNT(1) FROM <sys_vqueue_entry_status (V2) | sys_vqueues (V1)> WHERE [<stage/status pin> AND] <entry filters> [AND entry_id IN (SELECT id FROM sys_invocation_status WHERE <filters only it has> LIMIT 100000)] GROUP BY stage, status [, target_service_name] [sampled: FROM (SELECT <columns> FROM … [WHERE <stage pin>] LIMIT 1000000)]',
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
      'SELECT <counter columns> FROM sys_user_limits [WHERE rule_pattern = ? | rule_pattern IS NOT NULL | <filters> | <search ILIKE>] ORDER BY <multi-key sort> LIMIT ≤1001',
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
      'SELECT <rule columns> FROM sys_rules [WHERE pattern = ?] ORDER BY pattern ASC|DESC LIMIT ≤1001',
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
  'stats/services': {
    description:
      'Read entry counts per service, handler, stage, and status from the service stats table.',
    shape:
      'SELECT service_name, handler, kind, stage, status, num_entries FROM sys_service_stats [WHERE <service/handler filters>]',
    tables: ['sys_service_stats'],
  },
  'stats/virtual-objects': {
    description:
      'Read entry counts per virtual object, handler, stage, and status from the virtual object stats table for virtual-object-scoped summaries.',
    shape:
      'SELECT service_name, scope, key, handler, kind, stage, status, num_entries FROM sys_virtual_object_stats [WHERE <service/scope/key/handler filters>]',
    tables: ['sys_virtual_object_stats'],
  },
  'virtual-objects/backlogs-from-stats': {
    description:
      'Sum inbox backlog per selected virtual object instance from the virtual object stats table.',
    shape:
      "SELECT key, scope, SUM(CASE WHEN stage = 'inbox' THEN num_entries ELSE 0 END) FROM sys_virtual_object_stats WHERE service_name = ? AND (<identity OR-list>) GROUP BY key, scope",
    tables: ['sys_virtual_object_stats'],
  },
  'virtual-objects/backlogs-from-vqueue-meta': {
    description:
      'Sum inbox backlog per selected virtual object instance from VQueue metadata.',
    shape:
      'SELECT lock_name, scope, SUM(num_inbox) FROM sys_vqueue_meta WHERE [partition_key IN (…) AND] service_name = ? AND (<identity OR-list>) GROUP BY lock_name, scope',
    tables: ['sys_vqueue_meta'],
  },
  'virtual-objects/identities-by-backlog': {
    description:
      'Rank virtual object instances by inbox backlog when the Instances table sorts by backlog.',
    shape:
      'SELECT lock_name, scope, SUM(num_inbox) AS backlog FROM sys_vqueue_meta WHERE service_name = ? AND num_inbox > 0 [AND <search/filters>] GROUP BY lock_name, scope ORDER BY backlog DESC, lock_name, scope LIMIT 51',
    tables: ['sys_vqueue_meta'],
  },
  'virtual-objects/identities-from-invocations': {
    description:
      'Discover virtual object instances with non-completed invocations targeting them (Instances table).',
    shape:
      "SELECT DISTINCT [partition_key,] target_service_key, scope FROM sys_invocation_status WHERE target_service_name = ? AND target_service_ty = 'virtual_object' AND status <> 'completed' [AND <search/filters>] LIMIT 51",
    tables: ['sys_invocation_status'],
  },
  'virtual-objects/instances-from-stats': {
    description:
      'List virtual object instances of a service from the virtual object stats table, unordered, to fill the Instances table after the objects with a backlog.',
    shape:
      'SELECT DISTINCT key, scope FROM sys_virtual_object_stats WHERE service_name = ? [AND <search/filters>] LIMIT 102',
    tables: ['sys_virtual_object_stats'],
  },
  'virtual-objects/instances-with-backlog-from-stats': {
    description:
      'List the virtual object instances of a service with the largest inbox backlog from the virtual object stats table (Instances table).',
    shape:
      "SELECT key, scope, SUM(num_entries) AS backlog FROM sys_virtual_object_stats WHERE service_name = ? AND stage = 'inbox' [AND <search/filters>] GROUP BY key, scope ORDER BY backlog DESC LIMIT 51",
    tables: ['sys_virtual_object_stats'],
  },
  'virtual-objects/identities-from-vqueue-meta': {
    description:
      'Discover virtual object instances with unfinished queue entries from VQueue metadata (Instances table).',
    shape:
      'SELECT DISTINCT [partition_key,] lock_name, scope FROM sys_vqueue_meta WHERE service_name = ? AND (num_inbox > 0 OR num_running > 0 OR …) [AND <search/filters>] LIMIT 51',
    tables: ['sys_vqueue_meta'],
  },
  'virtual-objects/inbox-count': {
    description:
      'Sum a virtual object’s inbox size from its VQueue metadata for the Inbox panel.',
    shape:
      'SELECT SUM(num_inbox) FROM sys_vqueue_meta WHERE service_name = ? AND lock_name = ? AND scope …',
    tables: ['sys_vqueue_meta'],
  },
  'virtual-objects/lock': {
    description:
      'Read the current holder of a virtual object’s exclusive lock.',
    shape:
      'SELECT acquired_by, acquired_at FROM sys_locks WHERE lock_name = ? AND scope … AND acquired_by IS NOT NULL LIMIT 1',
    tables: ['sys_locks'],
  },
  'virtual-objects/locks-for-instances': {
    description:
      'Fetch lock holders for the listed virtual object instances (Instances table).',
    shape:
      'SELECT lock_name, scope, acquired_by, acquired_at FROM sys_locks WHERE acquired_by IS NOT NULL AND (<identity OR-list>)',
    tables: ['sys_locks'],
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
      "SELECT <entry columns> FROM <sys_vqueue_entry_status (V2) | sys_vqueues (V1)> WHERE id IN (SELECT id FROM sys_vqueue_meta WHERE service_name = ? AND lock_name = ? AND scope = ? AND num_inbox > 0 LIMIT 250) AND stage = 'inbox' ORDER BY run_at ASC NULLS LAST LIMIT 26",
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
      'SELECT <meta columns> FROM sys_vqueue_meta [WHERE <filters>] [ORDER BY <multi-key sort> NULLS LAST] LIMIT ≤251',
    tables: ['sys_vqueue_meta'],
  },
  'vqueues/metadata-by-ids': {
    description:
      'Hydrate VQueue metadata for the discovered busiest queue ids (VQueues landing view).',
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
      'Fetch one stage’s entries (Inbox, Running, …) for the VQueue details tabs.',
    shape:
      'SELECT <entry columns> FROM <sys_vqueue_entry_status (V2) | sys_vqueues (V1)> WHERE id = ? AND stage = ? LIMIT 26',
    tables: ['sys_vqueues', 'sys_vqueue_entry_status'],
  },
  'vqueues/workload-discovery': {
    description:
      'Discover the VQueues with the most unfinished entries for the default VQueues landing view.',
    shape:
      "SELECT id, COUNT(*) AS workload FROM <sys_vqueue_entry_status (V2) | sys_vqueues (V1)> WHERE stage IN ('inbox', 'running', 'suspended', 'paused') GROUP BY id ORDER BY workload DESC LIMIT ≤251",
    tables: ['sys_vqueues', 'sys_vqueue_entry_status'],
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
  'workflows/runs-page': {
    description:
      'Select the most recent workflow-run invocation ids matching search and filters for the Workflow runs table.',
    shape:
      "SELECT id FROM sys_invocation_status WHERE target_service_name = ? AND target_service_ty = 'workflow' AND target_handler_name = ? [AND <search LIKE>] [AND <filters>] ORDER BY created_at DESC NULLS LAST LIMIT 51",
    tables: ['sys_invocation_status'],
  },
} as const satisfies Record<string, QueryDefinition>;

export type QueryId = keyof typeof QUERY_DEFINITIONS;
