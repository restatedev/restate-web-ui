import {
  COLUMN_NAMES,
  getDefaultInvocationColumns,
  setDefaultColumns,
} from './columns';

describe('invocation columns', () => {
  it('does not include Limit key by default', () => {
    expect(getDefaultInvocationColumns()).not.toContain('limit_key');
  });

  it('does not write Limit key into the default column query', () => {
    const searchParams = setDefaultColumns(new URLSearchParams());

    expect(searchParams.getAll('column')).not.toContain('limit_key');
  });

  it('shows Last transition at instead of Modified at where the transition sort exists', () => {
    expect(getDefaultInvocationColumns('stage-columns')).toEqual([
      'id',
      'created_at',
      'transitioned_at',
      'duration',
      'target',
      'status',
    ]);
    expect(getDefaultInvocationColumns('entry-tables')).toContain(
      'transitioned_at',
    );
    expect(getDefaultInvocationColumns()).toContain('modified_at');
    expect(getDefaultInvocationColumns()).not.toContain('transitioned_at');
    expect(COLUMN_NAMES.transitioned_at).toBe('Last transition at');
  });

  it('labels the journal column without the relocated last entry', () => {
    expect(COLUMN_NAMES.journal_size).toBe('Journal');
  });
});
