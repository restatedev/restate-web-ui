import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { afterEach, describe, expect, it } from 'vitest';
import { issueQueue } from './issue-queue';
import { createSystemHealthMonitor } from './monitor';

const SUMMARY_PATH = '/query/v2/invocations/summary';
const ATTENTION_PATH = '/query/v2/invocations/attention';

function stage(key: string, statuses: string[], count: number) {
  return {
    key,
    label: key,
    statuses,
    count,
    breakdownIsPartial: false,
    breakdownCoverage: 'full',
    breakdownCanRefine: false,
  };
}

const SUMMARY_WITH_FAILURES = {
  stageBuckets: [stage('finished', ['succeeded', 'failed'], 200)],
  statusBuckets: [
    {
      key: 'succeeded',
      label: 'Succeeded',
      statuses: ['succeeded'],
      count: 150,
    },
    { key: 'failed', label: 'Failed', statuses: ['failed'], count: 50 },
  ],
  serviceBuckets: [],
};

const SUMMARY_WITH_STUCK_WORK = {
  stageBuckets: [
    stage('inbox', ['new', 'ready', 'backing-off'], 300),
    stage('running', ['running'], 100),
    stage('paused', ['paused'], 100),
  ],
  statusBuckets: [
    { key: 'new', label: 'New', statuses: ['new'], count: 100 },
    { key: 'ready', label: 'Ready', statuses: ['ready'], count: 100 },
    {
      key: 'backing-off',
      label: 'Backing off',
      statuses: ['backing-off'],
      count: 100,
    },
    { key: 'running', label: 'Running', statuses: ['running'], count: 100 },
    { key: 'paused', label: 'Paused', statuses: ['paused'], count: 100 },
  ],
  serviceBuckets: [],
};

const DEPLOYMENTS_SUMMARY = {
  stageBuckets: [],
  statusBuckets: [],
  serviceBuckets: [],
  deploymentBuckets: [{ deployment: 'dp_1', count: 3, statusBuckets: [] }],
};

function fetchSummary(client: QueryClient, view: string, data: unknown) {
  return client.fetchQuery({
    queryKey: [SUMMARY_PATH, { body: { view } }],
    queryFn: async () => data,
    meta: { overviewRefresh: true, path: SUMMARY_PATH, method: 'post' },
  });
}

function showNeedsAttention(client: QueryClient) {
  return new QueryObserver(client, {
    queryKey: [ATTENTION_PATH],
    queryFn: async () => ({ groups: [], queryDurationMs: 0 }),
    meta: { overviewRefresh: true, path: ATTENTION_PATH, method: 'post' },
  }).subscribe(() => undefined);
}

function issueLabels() {
  return issueQueue.visibleToasts.map(({ content }) => content.label);
}

describe('createSystemHealthMonitor', () => {
  let cleanup: (() => void) | undefined;
  afterEach(() => cleanup?.());

  it('keeps global issues when a non-stage summary view refreshes', async () => {
    const client = new QueryClient();
    cleanup = createSystemHealthMonitor(client).cleanup;

    await fetchSummary(client, 'all', SUMMARY_WITH_FAILURES);
    expect(issueLabels()).toEqual([
      'Failure rate above 10% of completed invocations',
    ]);

    await fetchSummary(client, 'deployments', DEPLOYMENTS_SUMMARY);
    await fetchSummary(client, 'count', { ...DEPLOYMENTS_SUMMARY, total: 3 });
    expect(issueLabels()).toEqual([
      'Failure rate above 10% of completed invocations',
    ]);
  });

  it('leaves paused, retrying and waiting invocations to Needs attention while it is shown', async () => {
    const client = new QueryClient();
    cleanup = createSystemHealthMonitor(client).cleanup;

    await fetchSummary(client, 'all', SUMMARY_WITH_STUCK_WORK);
    expect(issueLabels()).toHaveLength(4);

    const hideNeedsAttention = showNeedsAttention(client);
    await fetchSummary(client, 'all', SUMMARY_WITH_STUCK_WORK);
    expect(issueLabels()).toEqual([]);

    hideNeedsAttention();
    await fetchSummary(client, 'all', SUMMARY_WITH_STUCK_WORK);
    expect(issueLabels()).toHaveLength(4);
  });
});
