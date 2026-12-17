import type {
  QueryClauseSchema,
  QueryClauseType,
} from '@restate/ui-query-builder';
import { describeSavedViewValue } from './savedViewDetails';

const SCHEMA = [
  {
    id: 'status',
    label: 'Status',
    type: 'STRING_LIST',
    operations: [
      { value: 'IN', label: 'is' },
      { value: 'NOT_IN', label: 'is not' },
    ],
    options: [
      { value: 'failed', label: 'Failed' },
      { value: 'paused', label: 'Paused' },
    ],
  },
] as QueryClauseSchema<QueryClauseType>[];

describe('describeSavedViewValue', () => {
  it('describes filters, sort, columns and scan', () => {
    const value = new URLSearchParams([
      [
        'filter_status',
        JSON.stringify({ operation: 'NOT_IN', value: ['failed', 'paused'] }),
      ],
      ['sort_field', 'created_at'],
      ['sort_order', 'ASC'],
      ['column', 'id'],
      ['column', 'status'],
      ['scan', 'partial'],
    ]).toString();
    expect(describeSavedViewValue(value, SCHEMA)).toEqual([
      {
        label: 'Filters',
        values: [
          { label: 'Status', operation: 'is not', value: 'Failed, Paused' },
        ],
        emptyText: 'All invocations',
      },
      {
        label: 'Sort',
        values: ['Created at, ascending'],
        emptyText: 'Default',
      },
      {
        label: 'Columns',
        values: ['Invocation, Status'],
        emptyText: 'Default',
      },
      { label: 'Scan', values: ['Partial'], emptyText: 'Default' },
    ]);
  });

  it('falls back to defaults for an empty view', () => {
    const details = describeSavedViewValue('sort_field=none', SCHEMA);
    expect(details.map(({ values }) => values)).toEqual([[], [], [], []]);
  });
});
