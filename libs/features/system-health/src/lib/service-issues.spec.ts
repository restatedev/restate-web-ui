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
  it('does not present cancelled invocations as failed in the Overview', () => {
    const counts = new Map([
      ['succeeded', 90],
      ['cancelled', 10],
    ]);
    expect(getGlobalIssues(counts, { showsProblems: true })[0]?.label).toBe(
      '0 failed, 10 cancelled and 0 killed out of 100 retained completions',
    );
  });

  it('keeps independent checks visible and distinguishes unsuccessful outcomes', () => {
    expect(getGlobalIssues(STATUS_COUNTS).map(({ status }) => status)).toEqual([
      'failed',
      'backing-off',
      'paused',
      'new',
      'ready',
    ]);
    const active = getGlobalIssues(STATUS_COUNTS, { showsProblems: true });
    expect(active.map(({ status }) => status)).toEqual([
      'failed',
      'backing-off',
      'paused',
      'new',
      'ready',
    ]);
    expect(active[0]?.label).toContain('cancelled');
    expect(
      getServiceIssues({ statusCounts: STATUS_COUNTS }).map(
        ({ status }) => status,
      ),
    ).toEqual(['failed', 'backing-off', 'paused', 'new', 'ready']);
  });
});
