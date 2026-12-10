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

  it('leaves Last status change and Modified at out of the defaults', () => {
    expect(getDefaultInvocationColumns()).toEqual([
      'id',
      'created_at',
      'duration',
      'target',
      'status',
    ]);
    expect(COLUMN_NAMES.transitioned_at).toBe('Last status change');
  });

  it('labels the journal column without the relocated last entry', () => {
    expect(COLUMN_NAMES.journal_size).toBe('Journal');
  });
});
