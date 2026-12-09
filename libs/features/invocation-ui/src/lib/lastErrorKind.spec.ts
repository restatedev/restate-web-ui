import { describe, expect, it } from 'vitest';
import { getInvocationCodeErrorKind, getLastErrorKind } from './lastErrorKind';

describe('getLastErrorKind', () => {
  it('calls RT0016 a journal mismatch', () => {
    expect(
      getLastErrorKind({ errorCode: 'RT0016', relatedCommandType: 'Run' }),
    ).toBe('journal-mismatch');
  });

  it('calls RT0007 without a related command a handler error', () => {
    expect(getLastErrorKind({ errorCode: 'RT0007' })).toBe('handler');
  });

  it('leaves errors in a run block and other errors without a kind', () => {
    expect(
      getLastErrorKind({ errorCode: 'RT0007', relatedCommandType: 'Run' }),
    ).toBeUndefined();
    expect(
      getLastErrorKind({ errorCode: 'RT0007', relatedCommandType: 'Call' }),
    ).toBeUndefined();
    expect(getLastErrorKind({ errorCode: 'RT0010' })).toBeUndefined();
    expect(getLastErrorKind({})).toBeUndefined();
  });
});

describe('getInvocationCodeErrorKind', () => {
  it('names the kind only while the invocation is retrying or paused', () => {
    expect(
      getInvocationCodeErrorKind({
        status: 'paused',
        last_failure_error_code: 'RT0016',
      }),
    ).toBe('journal-mismatch');
    expect(
      getInvocationCodeErrorKind({
        status: 'running',
        last_failure_error_code: 'RT0016',
      }),
    ).toBeUndefined();
  });
});
