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

describe('invocation shortcut sorting', () => {
  it('keeps created_at sorts when the transition sort is unavailable', () => {
    for (const id of ['processing', 'inflight', 'all']) {
      expect(sort(getInvocationPresetSearch(id, undefined))).toEqual([
        'created_at',
        'DESC',
      ]);
    }
    expect(sort(getInvocationPresetSearch('stuck', undefined))).toEqual([
      'created_at',
      'ASC',
    ]);
  });

  it('sorts status presets by last transition with the entry index, All by creation', () => {
    for (const id of STATUS_PRESETS) {
      expect(sort(getInvocationPresetSearch(id, 'stage-index'))).toEqual([
        'transitioned_at',
        'DESC',
      ]);
    }
    expect(sort(getInvocationPresetSearch('all', 'stage-index'))).toEqual([
      'created_at',
      'DESC',
    ]);
  });

  it('keeps the created_at sorts when the server scans for the stage columns', () => {
    for (const id of ['processing', 'inflight', 'all']) {
      expect(sort(getInvocationPresetSearch(id, 'stage-columns'))).toEqual([
        'created_at',
        'DESC',
      ]);
    }
    expect(sort(getInvocationPresetSearch('stuck', 'stage-columns'))).toEqual([
      'created_at',
      'ASC',
    ]);
  });

  it('sorts every preset by last transition with the legacy indexes', () => {
    for (const id of [...STATUS_PRESETS, 'all']) {
      expect(sort(getInvocationPresetSearch(id, 'entry-tables'))).toEqual([
        'transitioned_at',
        'DESC',
      ]);
    }
  });
});

describe('invocation shortcut columns', () => {
  function columns(search: string) {
    return new URLSearchParams(search).getAll('column');
  }

  it('shows Last transition at instead of Modified at where the transition sort exists', () => {
    for (const transitionSort of [
      'stage-index',
      'stage-columns',
      'entry-tables',
    ] as const) {
      expect(columns(getInvocationPresetSearch('all', transitionSort))).toEqual(
        ['id', 'created_at', 'transitioned_at', 'duration', 'target', 'status'],
      );
    }
    expect(columns(getInvocationPresetSearch('all', undefined))).toEqual([
      'id',
      'created_at',
      'modified_at',
      'duration',
      'target',
      'status',
    ]);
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
    ]);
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
