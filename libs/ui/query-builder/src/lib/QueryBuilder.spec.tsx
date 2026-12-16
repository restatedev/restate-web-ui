import { act, render, renderHook, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { AddQueryTrigger, QueryBuilder, useQueryBuilder } from './QueryBuilder';
import {
  QueryClause,
  type QueryClauseSchema,
  type QueryClauseType,
} from './Query';

function customSchema(source: string) {
  return {
    id: 'custom',
    label: 'Custom',
    operations: [{ value: 'EQUALS', label: 'is' }],
    type: 'CUSTOM_STRING',
    metadata: { source },
  } satisfies QueryClauseSchema<'CUSTOM_STRING'>;
}

function SelectedClause({ item }: { item: QueryClause<QueryClauseType> }) {
  return (
    <span>
      {String(item.schema.metadata?.source)}:{item.fieldValue}
    </span>
  );
}

function Harness() {
  const [schema, setSchema] = useState<QueryClauseSchema<QueryClauseType>[]>([
    customSchema('initial'),
  ]);
  const query = useQueryBuilder();

  return (
    <>
      <button onClick={() => setSchema([customSchema('resolved')])}>
        Resolve schema
      </button>
      <QueryBuilder query={query} schema={schema} multiple>
        <AddQueryTrigger
          placeholder="Filter…"
          title="Filters"
          showSectionTitle={false}
        >
          {SelectedClause}
        </AddQueryTrigger>
      </QueryBuilder>
    </>
  );
}

function RemovableClause({
  item,
  onRemove,
}: {
  item: QueryClause<QueryClauseType>;
  onRemove?: VoidFunction;
}) {
  return <button onClick={onRemove}>Remove {item.id}</button>;
}

const KEPT = {
  id: 'kept',
  label: 'Kept',
  operations: [{ value: 'EQUALS', label: 'is' }],
  type: 'STRING',
} satisfies QueryClauseSchema<'STRING'>;
const LOCKED_SCHEMA = [customSchema('added'), KEPT];

function LockedHarness() {
  const [initialClauses] = useState(() => [
    new QueryClause(KEPT, { operation: 'EQUALS', value: 'x' }),
  ]);
  const query = useQueryBuilder(initialClauses);

  return (
    <QueryBuilder
      query={query}
      schema={LOCKED_SCHEMA}
      multiple
      canRemoveItem={() => false}
    >
      <AddQueryTrigger
        placeholder="Filter…"
        title="Filters"
        showSectionTitle={false}
      >
        {RemovableClause}
      </AddQueryTrigger>
    </QueryBuilder>
  );
}

describe('useQueryBuilder', () => {
  it('keeps a new clause while the same URL filters finish loading', () => {
    const { result, rerender } = renderHook(
      (loading) =>
        useQueryBuilder(
          [new QueryClause(KEPT, { operation: 'EQUALS', value: 'x' })],
          loading,
        ),
      { initialProps: true },
    );
    const draft = new QueryClause(customSchema('pending'));
    act(() => result.current.append(draft));
    rerender(false);
    expect(result.current.items).toHaveLength(2);
    expect(result.current.getItem(draft.id)).toBe(draft);
  });

  it('restores a different State key with the same operator and value', () => {
    const { result, rerender } = renderHook(
      (fieldValue) =>
        useQueryBuilder([
          new QueryClause(
            { ...KEPT, type: 'KEY_VALUE' },
            {
              operation: 'EQUALS',
              value: 'started',
              fieldValue,
            },
          ),
        ]),
      { initialProps: 'mode.name' },
    );
    rerender('phase.name');
    expect(result.current.items[0]?.fieldValue).toBe('phase.name');
  });
});

describe('AddQueryTrigger', () => {
  it('uses the latest schema from a stable add handler', async () => {
    const user = userEvent.setup();
    render(<Harness />);

    await user.click(screen.getByRole('button', { name: 'Resolve schema' }));
    const combobox = screen.getByRole('combobox', { name: 'Filters' });
    await user.click(combobox);
    await user.type(combobox, 'tenant{Enter}');

    expect(screen.getByText('resolved:tenant')).toBeTruthy();
  });

  it('removes the clause being added even when clauses are locked', async () => {
    const user = userEvent.setup();
    render(<LockedHarness />);

    const combobox = screen.getByRole('combobox', { name: 'Filters' });
    await user.click(combobox);
    await user.type(combobox, 'tenant{Enter}');
    await user.keyboard('{Escape}');

    await user.click(screen.getByRole('button', { name: 'Remove kept' }));
    expect(
      screen.getByRole('button', { name: 'Remove kept', hidden: true }),
    ).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Remove custom' }));
    expect(
      screen.queryByRole('button', { name: 'Remove custom', hidden: true }),
    ).toBeNull();
  });
});
