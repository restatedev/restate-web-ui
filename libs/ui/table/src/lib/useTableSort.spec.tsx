import { it, expect } from 'vitest';
import { readTableSort } from './useTableSort';
const options = {
  columns: ['usage', 'waiting'],
  initial: { column: 'waiting', direction: 'descending' },
} as const;
it('validates sort links against the table and keeps explicit no sorting', () => {
  expect(readTableSort('usage:ascending', options)).toEqual({
    column: 'usage',
    direction: 'ascending',
  });
  expect(readTableSort('none', options)).toBeUndefined();
  for (const raw of [
    null,
    '',
    'status:ascending',
    'usage:other',
    'usage:descending:extra',
  ])
    expect(readTableSort(raw, options)).toEqual(options.initial);
});
