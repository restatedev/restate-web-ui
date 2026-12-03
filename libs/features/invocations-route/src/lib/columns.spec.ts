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

  it('shows Status since instead of Modified at on every server', () => {
    expect(getDefaultInvocationColumns()).toEqual([
      'id',
      'created_at',
      'transitioned_at',
      'duration',
      'target',
      'status',
    ]);
    expect(COLUMN_NAMES.transitioned_at).toBe('Status since');
  });

  it('labels the journal column without the relocated last entry', () => {
    expect(COLUMN_NAMES.journal_size).toBe('Journal');
  });
});
