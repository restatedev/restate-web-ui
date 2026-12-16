import {
  INVOCATION_STATUS_DEFINITIONS,
  TERMINAL_INVOCATION_STATUSES,
  type Deployment,
} from '@restate/data-access-admin-api-spec';
import { MIN_SUPPORTED_SERVICE_PROTOCOL_VERSION } from '@restate/features-deployment';
import { SLA_THRESHOLDS, MIN_TRAFFIC_THRESHOLD } from './thresholds';

export type IssueSeverity = 'high' | 'low';

export type IssueKind = 'sla' | 'deprecated-sdk' | 'throttled';

export interface ServiceIssue {
  kind: IssueKind;
  severity: IssueSeverity;
  label: string;
  status?: string;
}

const COMPLETED_STATUSES = new Set<string>(TERMINAL_INVOCATION_STATUSES);
const NON_COMPLETED_STATUSES = new Set<string>([
  'inbox',
  ...INVOCATION_STATUS_DEFINITIONS.filter(
    ({ stage }) => stage !== 'finished',
  ).map(({ key }) => key),
]);

export function checkSlaThresholds(
  statusCounts: Map<string, number>,
): ServiceIssue[] {
  const issues: ServiceIssue[] = [];

  let completed = 0;
  let nonCompleted = 0;
  for (const [status, count] of statusCounts) {
    if (COMPLETED_STATUSES.has(status)) completed += count;
    if (NON_COMPLETED_STATUSES.has(status)) nonCompleted += count;
  }

  for (const [status, threshold] of Object.entries(SLA_THRESHOLDS)) {
    const count =
      status === 'failed'
        ? (statusCounts.get('failed') ?? 0) +
          (statusCounts.get('cancelled') ?? 0) +
          (statusCounts.get('killed') ?? 0)
        : (statusCounts.get(status) ?? 0);
    if (count === 0) continue;

    const denominator = status === 'failed' ? completed : nonCompleted;
    if (denominator < MIN_TRAFFIC_THRESHOLD) continue;

    const ratio = count / denominator;
    if (ratio >= threshold.high) {
      issues.push({
        kind: 'sla',
        severity: 'high',
        label: threshold.highLabel,
        status,
      });
    } else if (ratio >= threshold.low) {
      issues.push({
        kind: 'sla',
        severity: 'low',
        label: threshold.lowLabel,
        status,
      });
    }
  }

  return issues;
}
export function getServiceIssues({
  deployment,
  statusCounts,
}: {
  deployment?: Deployment;
  statusCounts: Map<string, number>;
}): ServiceIssue[] {
  const issues: ServiceIssue[] = [];

  if (
    deployment &&
    deployment.max_protocol_version < MIN_SUPPORTED_SERVICE_PROTOCOL_VERSION
  ) {
    issues.push({
      kind: 'deprecated-sdk',
      severity: 'low',
      label: 'Deployment uses an outdated SDK version that may lose support',
    });
  }

  issues.push(...checkSlaThresholds(statusCounts));
  return issues;
}

export function getGlobalIssues(
  globalStatusCounts: Map<string, number>,
  { showsProblems = false }: { showsProblems?: boolean } = {},
): ServiceIssue[] {
  const issues = checkSlaThresholds(globalStatusCounts);
  if (!showsProblems) return issues;
  const count = (status: string) => globalStatusCounts.get(status) ?? 0;
  const completed = TERMINAL_INVOCATION_STATUSES.reduce(
    (sum, key) => sum + count(key),
    0,
  );
  return issues.map((issue) =>
    issue.status === 'failed'
      ? {
          ...issue,
          label: `${count('failed')} failed, ${count('cancelled')} cancelled and ${count('killed')} killed out of ${completed} retained completions`,
        }
      : issue,
  );
}

export function issuesSortScore(issues: ServiceIssue[]): number {
  let highCount = 0;
  let lowCount = 0;
  for (const issue of issues) {
    if (issue.severity === 'high') highCount++;
    else lowCount++;
  }
  return highCount * 1000 + lowCount;
}
