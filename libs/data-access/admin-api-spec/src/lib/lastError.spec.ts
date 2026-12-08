import { describe, expect, it } from 'vitest';
import { getLastErrorKind, isCodeLastErrorKind } from './lastError.js';

describe('getLastErrorKind', () => {
  it('calls RT0016 a journal mismatch', () => {
    expect(
      getLastErrorKind({ errorCode: 'RT0016', relatedCommandType: 'Run' }),
    ).toBe('journal-mismatch');
  });

  it('calls RT0007 without a related command a handler error', () => {
    expect(getLastErrorKind({ errorCode: 'RT0007' })).toBe('handler');
  });

  it('calls RT0007 in a run block an error in a run', () => {
    expect(
      getLastErrorKind({ errorCode: 'RT0007', relatedCommandType: 'Run' }),
    ).toBe('run');
  });

  it('leaves other errors without a kind', () => {
    expect(
      getLastErrorKind({ errorCode: 'RT0007', relatedCommandType: 'Call' }),
    ).toBeUndefined();
    expect(getLastErrorKind({ errorCode: 'RT0010' })).toBeUndefined();
    expect(getLastErrorKind({})).toBeUndefined();
  });

  it('counts only journal mismatches and handler errors as code errors', () => {
    expect(isCodeLastErrorKind('journal-mismatch')).toBe(true);
    expect(isCodeLastErrorKind('handler')).toBe(true);
    expect(isCodeLastErrorKind('run')).toBe(false);
    expect(isCodeLastErrorKind(undefined)).toBe(false);
  });
});
