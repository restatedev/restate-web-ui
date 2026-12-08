import type { Invocation } from '@restate/data-access-admin-api-spec';
import {
  formatRetryBackoff,
  formatRetryLimit,
  formatRetryMaxAttempts,
  getRetryAttempt,
  getRetryLimit,
} from './retryLimit';

const policy = {
  initialInterval: '500ms',
  maxInterval: '1m',
  exponentiationFactor: 2,
  maxAttempts: 70,
  onMaxAttempts: 'Pause' as const,
};

describe('getRetryAttempt', () => {
  it('counts the attempts the server compares with the limit', () => {
    expect(
      getRetryAttempt({
        retry_count: 2,
        vqueue: { retry_attempts: 10 },
      } as unknown as Invocation),
    ).toBe(10);
  });

  it('falls back to the retry count without VQueue state', () => {
    expect(getRetryAttempt({ retry_count: 4 } as Invocation)).toBe(4);
  });
});

describe('getRetryLimit', () => {
  it('names the attempt, the limit and what happens after', () => {
    const limit = getRetryLimit(10, policy);
    expect(limit && formatRetryLimit(limit)).toBe(
      'Attempt 10 of 70 · then pauses',
    );
    const kill = getRetryLimit(10, { ...policy, onMaxAttempts: 'Kill' });
    expect(kill && formatRetryLimit(kill)).toBe(
      'Attempt 10 of 70 · then gets killed',
    );
  });

  it('says no limit when the policy has none', () => {
    const limit = getRetryLimit(3, { ...policy, maxAttempts: undefined });
    expect(limit && formatRetryLimit(limit)).toBe('Attempt 3 · no limit');
  });

  it('says nothing without a policy or before the first failure', () => {
    expect(getRetryLimit(3, undefined)).toBeUndefined();
    expect(getRetryLimit(0, policy)).toBeUndefined();
  });
});

describe('formatRetryBackoff', () => {
  it('shows the interval range and the factor', () => {
    expect(formatRetryBackoff(policy)).toBe('500ms – 1m, ×2');
    expect(formatRetryBackoff({ ...policy, exponentiationFactor: 1.5 })).toBe(
      '500ms – 1m, ×1.5',
    );
  });
});

describe('formatRetryMaxAttempts', () => {
  it('words the limit like the attempt line', () => {
    expect(formatRetryMaxAttempts(policy)).toBe('70 attempts, then pauses');
    expect(formatRetryMaxAttempts({ ...policy, onMaxAttempts: 'Kill' })).toBe(
      '70 attempts, then gets killed',
    );
    expect(formatRetryMaxAttempts({ ...policy, maxAttempts: undefined })).toBe(
      'no attempt limit',
    );
  });
});
