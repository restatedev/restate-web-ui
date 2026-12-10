import { describe, expect, it } from 'vitest';
import { getGlobalIssues, getServiceIssues } from './service-issues';

const STATUS_COUNTS = new Map([
  ['new', 50],
  ['ready', 50],
  ['backing-off', 50],
  ['paused', 50],
  ['running', 300],
  ['succeeded', 150],
  ['failed', 50],
]);

describe('service issues', () => {
  it('leaves every global threshold to the Problems card while it is shown', () => {
    expect(getGlobalIssues(STATUS_COUNTS).map(({ status }) => status)).toEqual([
      'failed',
      'backing-off',
      'paused',
      'new',
      'ready',
    ]);
    expect(getGlobalIssues(STATUS_COUNTS, { showsProblems: true })).toEqual([]);
    expect(
      getServiceIssues({ statusCounts: STATUS_COUNTS }).map(
        ({ status }) => status,
      ),
    ).toEqual(['failed', 'backing-off', 'paused', 'new', 'ready']);
  });
});
