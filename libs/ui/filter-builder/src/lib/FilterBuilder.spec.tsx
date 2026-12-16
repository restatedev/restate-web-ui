import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import {
  AddFilterTrigger,
  FilterBuilder,
  QueryClause,
  useFilterBuilder,
} from './FilterBuilder';
import { FilterChip } from './FilterChip';

function clause(id: string, label: string, value: string) {
  return new QueryClause(
    {
      id,
      label,
      type: 'STRING',
      operations: [{ value: 'EQUALS', label: 'is' }],
    },
    { operation: 'EQUALS', value },
  );
}

const service = clause('service', 'Service', 'Checkout');
const handler = clause('handler', 'Handler', 'pay');
const rule = clause('rule', 'Rule', 'Default');

function renderToolbar(
  clauses: QueryClause<'STRING'>[],
  { hiddenId, onClear }: { hiddenId?: string; onClear?: () => void } = {},
) {
  const schema = clauses.map((item) => item.schema);

  function Toolbar() {
    const query = useFilterBuilder(clauses);

    return (
      <FilterBuilder
        query={query}
        schema={schema}
        multiple
        canRemoveItem={(id) => id !== rule.id}
      >
        <AddFilterTrigger
          variant="toolbar"
          title="Filters"
          placeholder="Filter…"
          maxVisibleChips={5}
          isItemHidden={hiddenId ? (id) => id === hiddenId : undefined}
          onClear={onClear}
        >
          {(props) => (
            <FilterChip
              {...props}
              appearance="light"
              showRemove={props.item.id !== rule.id}
            />
          )}
        </AddFilterTrigger>
      </FilterBuilder>
    );
  }

  const router = createMemoryRouter([{ path: '/', element: <Toolbar /> }]);
  render(<RouterProvider router={router} />);
  return userEvent.setup();
}

const clearAll = { name: 'Clear all filters' };

describe('AddFilterTrigger toolbar', () => {
  it('clears multiple filters with one action', async () => {
    const onClear = vi.fn();
    const user = renderToolbar([service, handler], { onClear });
    await user.click(screen.getByRole('button', clearAll));
    expect(onClear).toHaveBeenCalledTimes(1);
  });

  it('keeps the input clear action hidden for sidebar-only selections', () => {
    const onClear = vi.fn();
    renderToolbar([service], { hiddenId: service.id, onClear });
    expect(
      screen.queryByRole('button', { name: 'Edit Service filter' }),
    ).toBeNull();
    expect(screen.queryByRole('button', { name: /^Clear/ })).toBeNull();
  });

  it('counts only visible conditions for the input clear action', () => {
    renderToolbar([service, handler], {
      hiddenId: service.id,
      onClear: vi.fn(),
    });
    expect(screen.queryByRole('button', { name: /^Clear/ })).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Remove Handler filter' }),
    ).toBeTruthy();
  });

  it('names the scope of clear when the sidebar also owns filters', async () => {
    const onClear = vi.fn();
    const user = renderToolbar(
      [service, handler, clause('key', 'Key', '123')],
      { hiddenId: service.id, onClear },
    );
    await user.click(
      screen.getByRole('button', { name: 'Clear filters in this field' }),
    );
    expect(onClear).toHaveBeenCalledTimes(1);
  });

  it('uses the chip removal instead of a second clear button for a single filter', async () => {
    const onClear = vi.fn();
    const user = renderToolbar([service], { onClear });
    expect(screen.queryByRole('button', clearAll)).toBeNull();
    await user.click(
      screen.getByRole('button', { name: 'Remove Service filter' }),
    );
    expect(
      screen.queryByRole('button', { name: 'Edit Service filter' }),
    ).toBeNull();
    expect(screen.queryByRole('button', clearAll)).toBeNull();
    expect(onClear).not.toHaveBeenCalled();
  });

  it('can reset a required filter that has no remove action', async () => {
    const onClear = vi.fn();
    const user = renderToolbar([rule], { onClear });
    expect(
      screen.getByRole('button', { name: 'Edit Rule filter' }),
    ).toBeTruthy();
    expect(
      screen.queryByRole('button', { name: 'Remove Rule filter' }),
    ).toBeNull();
    await user.click(screen.getByRole('button', clearAll));
    expect(onClear).toHaveBeenCalledTimes(1);
  });

  it('omits clear when no reset handler is provided', () => {
    renderToolbar([rule]);
    expect(screen.queryByRole('button', clearAll)).toBeNull();
  });
});
