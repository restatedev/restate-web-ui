import { describe, expect, it } from 'vitest';
import {
  findSavedInvocationView,
  getSavedViewState,
  savedViewHref,
  sharedViewHref,
  suggestSavedViewName,
  toSavedViewSearch,
  withPinnedScope,
  type SavedInvocationView,
} from './savedInvocationViews';
import {
  getInvocationsLastQuery,
  saveInvocationsLastQuery,
} from './invocationsLastQuery';

const list = (value: string[], operation = 'IN') =>
  JSON.stringify({ operation, value });

function view(value: URLSearchParams): SavedInvocationView {
  return { id: 'pay', name: 'Payments', value: value.toString(), createdAt: 1 };
}

const PAYMENTS = new URLSearchParams([
  ['filter_target_service_name', list(['Payments'])],
  ['sort_field', 'created_at'],
  ['sort_order', 'DESC'],
  ['scan', 'complete'],
]);

describe('saved invocation views', () => {
  it('keeps only filters, sort, columns and scan', () => {
    const params = new URLSearchParams(PAYMENTS);
    params.set('view', 'pay');
    params.set('page', '2');
    expect(new URLSearchParams(toSavedViewSearch(params)).has('view')).toBe(
      false,
    );
    expect(new URLSearchParams(toSavedViewSearch(params)).has('page')).toBe(
      false,
    );
  });

  it('opens a view by its id', () => {
    const saved = view(PAYMENTS);
    const href = savedViewHref('/invocations', saved);
    const params = new URLSearchParams(href.split('?')[1]);
    expect(findSavedInvocationView([saved], params)).toBe(saved);
    expect(getSavedViewState(saved, params).isEdited).toBe(false);
  });

  it('marks a view as edited when its filters change', () => {
    const params = new URLSearchParams(PAYMENTS);
    params.set('filter_target_service_name', list(['Orders']));
    expect(getSavedViewState(view(PAYMENTS), params).isEdited).toBe(true);
  });

  it('compares a view that pins a scope with the picked scope', () => {
    const pinned = new URLSearchParams(PAYMENTS);
    pinned.set(
      'filter_scope',
      JSON.stringify({ operation: 'EQUALS', value: 'acme.eu' }),
    );
    const isEdited = (value: URLSearchParams, scope?: string) =>
      getSavedViewState(
        view(value),
        withPinnedScope(view(value), PAYMENTS, scope),
      ).isEdited;
    expect(isEdited(pinned, 'acme.eu')).toBe(false);
    expect(isEdited(pinned, 'globex')).toBe(true);
    expect(isEdited(pinned)).toBe(true);
    expect(isEdited(PAYMENTS, 'acme.eu')).toBe(false);
  });

  it('narrows a view without a status filter instead of editing it', () => {
    const params = new URLSearchParams(PAYMENTS);
    params.set('filter_status', list(['paused']));
    expect(getSavedViewState(view(PAYMENTS), params)).toEqual({
      isEdited: false,
      narrowStatus: list(['paused']),
    });
  });

  it('ignores default columns when the view saved none', () => {
    const params = new URLSearchParams(PAYMENTS);
    params.append('column', 'id');
    params.append('column', 'status');
    expect(getSavedViewState(view(PAYMENTS), params).isEdited).toBe(false);
  });

  it('shares a link that carries the name', () => {
    const href = sharedViewHref('/ui/invocations', PAYMENTS, 'Payments');
    const params = new URLSearchParams(href.split('?')[1]);
    expect(params.get('view_name')).toBe('Payments');
    expect(params.get('filter_target_service_name')).toBe(list(['Payments']));
  });

  it('suggests a name from the filters', () => {
    const params = new URLSearchParams(PAYMENTS);
    params.set('filter_status', list(['paused']));
    expect(suggestSavedViewName(params)).toContain('Payments');
    expect(suggestSavedViewName(new URLSearchParams())).toBe('My view');
  });

  it('remembers the open view for the way back from an invocation', () => {
    const params = new URLSearchParams(
      savedViewHref('', view(PAYMENTS)).slice(1),
    );
    params.set('panel', 'inv_1');
    saveInvocationsLastQuery(params, '/env');
    const restored = getInvocationsLastQuery('/env');
    expect(restored?.get('view')).toBe('pay');
    expect(restored?.get('scan')).toBe('complete');
    expect(restored?.has('panel')).toBe(false);
  });

  it('counts a changed scan only when the link sets one', () => {
    const params = new URLSearchParams(PAYMENTS);
    params.set('scan', 'partial');
    const ignoreMissingScan = (key: string) =>
      key === 'scan' && !params.has('scan');
    expect(
      getSavedViewState(view(PAYMENTS), params, ignoreMissingScan).isEdited,
    ).toBe(true);
    params.delete('scan');
    expect(
      getSavedViewState(view(PAYMENTS), params, ignoreMissingScan).isEdited,
    ).toBe(false);
  });
});
