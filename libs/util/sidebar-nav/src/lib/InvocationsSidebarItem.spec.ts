import { describe, expect, it } from 'vitest';
import {
  getInvocationPresetSearch,
  getInvocationStatusPreset,
  listInvocationPresets,
} from './InvocationsSidebarItem';

function sort(search: string) {
  const params = new URLSearchParams(search);
  return [params.get('sort_field'), params.get('sort_order')];
}

const STATUS_PRESETS = [
  'processing',
  'inflight',
  'stuck',
  'completed',
  'suspended',
  'scheduled',
  'notcompleted',
];

const STATUS_SINCE_ORDERS: Record<string, string> = {
  stuck: 'ASC',
  completed: 'DESC',
};

describe('invocation shortcut sorting', () => {
  it('sorts Completed and Held up by Last status change where an index serves it', () => {
    for (const id of [...STATUS_PRESETS, 'all']) {
      const order = STATUS_SINCE_ORDERS[id];
      expect(sort(getInvocationPresetSearch(id, 'stage-index'))).toEqual(
        order ? ['transitioned_at', order] : ['created_at', 'DESC'],
      );
    }
  });

  it('sorts by created_at in the same direction where Last status change is a full scan', () => {
    for (const transitionSort of ['stage-columns', undefined] as const) {
      for (const id of [...STATUS_PRESETS, 'all']) {
        expect(sort(getInvocationPresetSearch(id, transitionSort))).toEqual([
          'created_at',
          STATUS_SINCE_ORDERS[id] ?? 'DESC',
        ]);
      }
    }
  });

  it('sorts every preset by Last status change with the legacy indexes', () => {
    for (const id of [...STATUS_PRESETS, 'all']) {
      expect(sort(getInvocationPresetSearch(id, 'entry-tables'))).toEqual([
        'transitioned_at',
        STATUS_SINCE_ORDERS[id] ?? 'DESC',
      ]);
    }
  });
});

describe('invocation shortcut columns', () => {
  function columns(search: string) {
    return new URLSearchParams(search).getAll('column');
  }

  it('carries the default columns on every server', () => {
    for (const transitionSort of [
      'stage-index',
      'stage-columns',
      'entry-tables',
      undefined,
    ] as const) {
      expect(columns(getInvocationPresetSearch('all', transitionSort))).toEqual(
        ['id', 'created_at', 'duration', 'target', 'status'],
      );
    }
  });

  it('keeps the columns the user picked in Held up', () => {
    for (const transitionSort of [
      'stage-index',
      'stage-columns',
      'entry-tables',
      undefined,
    ] as const) {
      expect(
        columns(getInvocationPresetSearch('stuck', transitionSort)),
      ).toEqual([]);
    }
  });
});

function statusParam(operation: 'IN' | 'NOT_IN', value: string[]) {
  return JSON.stringify({ operation, value });
}

describe('invocation status presets', () => {
  it('lists the rail presets first, then All, then the rest', () => {
    expect(listInvocationPresets().map(({ id }) => id)).toEqual([
      'processing',
      'inflight',
      'stuck',
      'all',
      'completed',
      'suspended',
      'scheduled',
      'notcompleted',
      'code-errors',
    ]);
  });

  it('gives a hint only to the views that need one', () => {
    const hinted = listInvocationPresets()
      .filter(({ hint }) => hint)
      .map(({ id }) => id);
    expect(hinted).toEqual([
      'inflight',
      'stuck',
      'suspended',
      'scheduled',
      'notcompleted',
      'code-errors',
    ]);
  });

  it('matches Code errors only with its last error filter', () => {
    const retryingOrPaused = new URLSearchParams({
      filter_status: statusParam('IN', ['backing-off', 'paused']),
    });
    const codeErrors = new URLSearchParams(retryingOrPaused);
    codeErrors.set(
      'filter_last_error',
      JSON.stringify({
        operation: 'IN',
        value: ['journal-mismatch', 'handler'],
      }),
    );
    expect(getInvocationStatusPreset(retryingOrPaused)).toBe('custom');
    expect(getInvocationStatusPreset(codeErrors)).toBe('code-errors');
  });

  it('matches a preset by its status filter alone', () => {
    const params = new URLSearchParams({
      filter_status: statusParam('IN', ['suspended']),
      filter_target_service_name: JSON.stringify({
        operation: 'IN',
        value: ['Greeter'],
      }),
    });
    expect(getInvocationStatusPreset(params)).toBe('suspended');
  });

  it('treats a URL without a status filter as All', () => {
    const params = new URLSearchParams({
      filter_target_service_name: JSON.stringify({
        operation: 'IN',
        value: ['Greeter'],
      }),
    });
    expect(getInvocationStatusPreset(params)).toBe('all');
  });

  it('matches the overview Not completed links to the Not completed view', () => {
    const params = new URLSearchParams({
      filter_status: statusParam('NOT_IN', [
        'succeeded',
        'failed',
        'cancelled',
        'killed',
      ]),
    });
    expect(getInvocationStatusPreset(params)).toBe('notcompleted');
  });

  it('matches a preset whatever the order of its statuses', () => {
    const completed = new URLSearchParams({
      filter_status: statusParam('IN', [
        'killed',
        'succeeded',
        'failed',
        'cancelled',
      ]),
    });
    const heldUp = new URLSearchParams({
      filter_status: statusParam('IN', [
        'new',
        'ready',
        'yielded',
        'backing-off',
        'paused',
      ]),
    });
    expect(getInvocationStatusPreset(completed)).toBe('completed');
    expect(getInvocationStatusPreset(heldUp)).toBe('stuck');
  });

  it('treats any other status filter as custom', () => {
    const params = new URLSearchParams({
      filter_status: statusParam('IN', ['paused', 'backing-off']),
    });
    expect(getInvocationStatusPreset(params)).toBe('custom');
  });
});
