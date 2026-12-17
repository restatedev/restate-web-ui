import { describe, expect, it } from 'vitest';
import {
  getInvocationCodeErrorKind,
  getJournalErrorKind,
  getLastErrorKind,
} from './lastErrorKind';

it('uses the parent command when classifying nested journal failures', () => {
  const error = { error: { restateCode: 'RT0007' } };
  expect(getJournalErrorKind(error)).toBe('handler');
  expect(getJournalErrorKind(error, 0)).toBeUndefined();
  expect(getJournalErrorKind({ relatedRestateErrorCode: 'RT0016' }, 2)).toBe(
    'journal-mismatch',
  );
});

describe('getLastErrorKind', () => {
  it('calls RT0016 a journal mismatch', () => {
    expect(
      getLastErrorKind({ errorCode: 'RT0016', relatedCommandType: 'Run' }),
    ).toBe('journal-mismatch');
  });

  it('calls RT0007 without a related command a handler error', () => {
    expect(getLastErrorKind({ errorCode: 'RT0007' })).toBe('handler');
  });

  it('leaves RT0007 with a related command index but no type without a kind', () => {
    expect(
      getLastErrorKind({ errorCode: 'RT0007', relatedCommandIndex: 3 }),
    ).toBeUndefined();
    expect(
      getLastErrorKind({ errorCode: 'RT0007', relatedCommandIndex: 0 }),
    ).toBeUndefined();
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

  it('reads the legacy entry index of older SDKs as a related command', () => {
    expect(
      getInvocationCodeErrorKind({
        status: 'backing-off',
        last_failure_error_code: 'RT0007',
        last_failure_related_entry_index: 2,
      }),
    ).toBeUndefined();
    expect(
      getInvocationCodeErrorKind({
        status: 'backing-off',
        last_failure_error_code: 'RT0007',
      }),
    ).toBe('handler');
  });
});
