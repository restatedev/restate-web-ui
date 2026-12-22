import { RestateError } from '@restate/util-errors';
import {
  getJournalPollInterval,
  getReferencedInvocationsPollInterval,
} from './journalPolling';

const COMPLETED_AT = '2026-01-01T00:00:10.000Z';
const success = { status: 'success', error: null } as const;

function failed(status: number) {
  return {
    status: 'error',
    error: new RestateError('error', undefined, undefined, undefined, status),
  } as const;
}

function invocation(fields: { completed_at?: string; isComplete: boolean }) {
  const { isComplete, ...rest } = fields;
  return {
    id: 'inv_root',
    journal_commands_size: 3,
    journal: {
      isComplete,
      entries: [
        { category: 'command', type: 'Input' },
        { category: 'command', type: 'Output' },
      ],
    },
    ...rest,
  } as Parameters<typeof getJournalPollInterval>[0]['data'];
}

describe('getJournalPollInterval', () => {
  it('polls a running invocation even when its journal is fully read', () => {
    const data = invocation({ isComplete: true });
    expect(getJournalPollInterval({ ...success, data })).toBe(1_000);
  });

  it('stops once the journal of a completed invocation is fully read, also with commands it has no entry for', () => {
    const data = invocation({ completed_at: COMPLETED_AT, isComplete: true });
    expect(getJournalPollInterval({ ...success, data })).toBe(false);
    expect(getJournalPollInterval({ ...failed(500), data })).toBe(false);
  });

  it('keeps polling a completed invocation until its last entries arrive', () => {
    const data = invocation({ completed_at: COMPLETED_AT, isComplete: false });
    expect(getJournalPollInterval({ ...success, data })).toBe(1_000);
  });

  it('slows down after an error and stops after a 404', () => {
    const data = invocation({ isComplete: true });
    expect(getJournalPollInterval({ ...failed(500), data })).toBe(10_000);
    expect(getJournalPollInterval({ ...failed(404), data })).toBe(false);
  });
});

describe('getReferencedInvocationsPollInterval', () => {
  const ids = ['inv_done', 'inv_child'];
  const statuses = (
    child: { status?: 'running' | 'succeeded' },
    misses: number,
  ) => ({
    ...success,
    data: {
      invocations: {
        inv_done: { status: 'succeeded' as const },
        inv_child: child,
      },
      misses: { inv_child: misses },
    },
  });

  it('polls while an invocation runs and stops once all are completed', () => {
    expect(
      getReferencedInvocationsPollInterval(
        ids,
        statuses({ status: 'running' }, 0),
        true,
      ),
    ).toBe(1_000);
    expect(
      getReferencedInvocationsPollInterval(
        ids,
        statuses({ status: 'succeeded' }, 0),
        false,
      ),
    ).toBe(false);
  });

  it('asks a few times for a missing invocation, then stops', () => {
    expect(
      getReferencedInvocationsPollInterval(ids, statuses({}, 2), true),
    ).toBe(1_000);
    expect(
      getReferencedInvocationsPollInterval(ids, statuses({}, 3), true),
    ).toBe(false);
  });

  it('looks for a missing invocation now and then while a shown invocation runs', () => {
    expect(
      getReferencedInvocationsPollInterval(ids, statuses({}, 3), false),
    ).toBe(10_000);
  });

  it('polls at the normal pace again once a missing invocation is found', () => {
    expect(
      getReferencedInvocationsPollInterval(
        ids,
        statuses({ status: 'running' }, 3),
        false,
      ),
    ).toBe(1_000);
  });
});
