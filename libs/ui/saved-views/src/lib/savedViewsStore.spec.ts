import {
  createSavedView,
  deleteSavedView,
  getDefaultSavedView,
  listSavedViews,
  MAX_SAVED_VIEWS,
  moveSavedViews,
  setDefaultSavedView,
  updateSavedView,
} from './savedViewsStore';

const KEY = 'test-saved-views';

function names(scope = '') {
  return listSavedViews(KEY, scope).map(({ name }) => name);
}

beforeEach(() => {
  localStorage.clear();
});

describe('savedViewsStore', () => {
  it('creates, renames and deletes views in one scope', () => {
    const payments = createSavedView(KEY, '', '  Payments  ', 'filter_a=1');
    createSavedView(KEY, '', 'Orders', 'filter_b=1');
    expect(names()).toEqual(['Payments', 'Orders']);

    updateSavedView(KEY, '', payments!.id, { name: 'Card payments' });
    expect(names()).toEqual(['Card payments', 'Orders']);

    deleteSavedView(KEY, '', payments!.id);
    expect(names()).toEqual(['Orders']);
  });

  it('keeps each environment apart', () => {
    createSavedView(KEY, '/env/a', 'Payments', 'filter_a=1');
    createSavedView(KEY, '/env/b', 'Orders', 'filter_b=1');
    expect(names('/env/a')).toEqual(['Payments']);
    expect(names('/env/b')).toEqual(['Orders']);
  });

  it('refuses empty names and views past the limit', () => {
    expect(createSavedView(KEY, '', '   ', 'filter_a=1')).toBeUndefined();
    for (let index = 0; index < MAX_SAVED_VIEWS; index++) {
      createSavedView(KEY, '', `View ${index}`, 'filter_a=1');
    }
    expect(createSavedView(KEY, '', 'One more', 'filter_a=1')).toBeUndefined();
    expect(listSavedViews(KEY, '')).toHaveLength(MAX_SAVED_VIEWS);
  });

  it('moves views before or after another view', () => {
    const [a, b, c] = ['A', 'B', 'C'].map((name) =>
      createSavedView(KEY, '', name, 'filter_a=1')!,
    );
    moveSavedViews(KEY, '', [c!.id], a!.id, 'before');
    expect(names()).toEqual(['C', 'A', 'B']);
    moveSavedViews(KEY, '', [c!.id], b!.id, 'after');
    expect(names()).toEqual(['A', 'B', 'C']);
  });

  it('keeps one default view per environment', () => {
    const a = createSavedView(KEY, '', 'A', 'filter_a=1')!;
    const b = createSavedView(KEY, '', 'B', 'filter_b=1')!;
    setDefaultSavedView(KEY, '', a.id);
    setDefaultSavedView(KEY, '', b.id);
    expect(getDefaultSavedView(KEY, '')?.name).toBe('B');
    expect(
      listSavedViews(KEY, '').filter((view) => view.isDefault),
    ).toHaveLength(1);
    setDefaultSavedView(KEY, '', undefined);
    expect(getDefaultSavedView(KEY, '')).toBeUndefined();
  });

  it('ignores stored data it cannot read', () => {
    localStorage.setItem(KEY, '{not json');
    expect(listSavedViews(KEY, '')).toEqual([]);
    localStorage.setItem(KEY, JSON.stringify({ '': [{ id: 1 }] }));
    expect(listSavedViews(KEY, '')).toEqual([]);
  });
});
