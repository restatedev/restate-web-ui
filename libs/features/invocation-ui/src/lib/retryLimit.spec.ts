import type { Invocation } from '@restate/data-access-admin-api-spec';
import {
  formatRetryBackoff,
  formatRetryLimit,
  formatRetryMaxAttempts,
  getAttemptCount,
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
  it('counts the failed attempts against the limit and says what happens after', () => {
    const limit = getRetryLimit(10, policy);
    expect(limit && formatRetryLimit(limit)).toBe(
      '10 of 70 attempts failed · 60 attempts left · then pauses',
    );
    const kill = getRetryLimit(10, { ...policy, onMaxAttempts: 'Kill' });
    expect(kill && formatRetryLimit(kill)).toBe(
      '10 of 70 attempts failed · 60 attempts left · then gets killed',
    );
  });

  it('never shows negative attempts after a policy change', () => {
    expect(getRetryLimit(71, policy)?.remaining).toBe(0);
    const limit = getRetryLimit(69, policy);
    expect(limit && formatRetryLimit(limit)).toContain('1 attempt left');
  });

  it('says no limit when the policy has none', () => {
    const limit = getRetryLimit(3, { ...policy, maxAttempts: undefined });
    expect(limit && formatRetryLimit(limit)).toBe(
      '3 attempts failed · no limit',
    );
    const one = getRetryLimit(1, { ...policy, maxAttempts: undefined });
    expect(one && formatRetryLimit(one)).toBe('1 attempt failed · no limit');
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
    expect(formatRetryMaxAttempts(policy)).toBe(
      '70 failed attempts, then pauses',
    );
    expect(formatRetryMaxAttempts({ ...policy, onMaxAttempts: 'Kill' })).toBe(
      '70 failed attempts, then gets killed',
    );
    expect(formatRetryMaxAttempts({ ...policy, maxAttempts: undefined })).toBe(
      'no attempt limit',
    );
  });
});

describe('getAttemptCount', () => {
  it('reads the counters of an invocation', () => {
    expect(
      getAttemptCount({
        num_attempts: 39,
        num_errors: 37,
        vqueue: { retry_attempts: 41 },
      } as unknown as Invocation),
    ).toBe(43);
  });
});
