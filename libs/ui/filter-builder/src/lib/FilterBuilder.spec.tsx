import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useRef } from 'react';
import { createMemoryRouter, Form, RouterProvider } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import {
  AddFilterTrigger,
  FilterBuilder,
  QueryClause,
  useFilterBuilder,
} from './FilterBuilder';

if (!HTMLElement.prototype.getAnimations) {
  Object.defineProperty(HTMLElement.prototype, 'getAnimations', {
    value: () => [],
    configurable: true,
  });
}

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
  clauses: QueryClause<'STRING' | 'STRING_LIST' | 'NUMBER'>[],
  {
    hiddenId,
    onClear,
    onSubmit,
  }: {
    hiddenId?: string;
    onClear?: () => void;
    onSubmit?: (value: string | undefined) => void;
  } = {},
  schema = clauses.map((item) => item.schema),
) {
  function Toolbar() {
    const query = useFilterBuilder(clauses);
    const formRef = useRef<HTMLFormElement>(null);

    const toolbar = (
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
          onItemRemove={() => {
            setTimeout(() => formRef.current?.requestSubmit(), 0);
          }}
          isItemHidden={hiddenId ? (id) => id === hiddenId : undefined}
          onClear={onClear}
        />
      </FilterBuilder>
    );
    if (!onSubmit) return toolbar;
    return (
      <Form
        ref={formRef}
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit(query.items[0]?.valueLabel);
        }}
      >
        {toolbar}
      </Form>
    );
  }

  const router = createMemoryRouter([{ path: '/', element: <Toolbar /> }]);
  render(<RouterProvider router={router} />);
  return userEvent.setup();
}

describe('FilterChip list editor', () => {
  const handlers = {
    id: 'handler',
    type: 'STRING_LIST' as const,
    label: 'Handler',
    options: [
      { value: 'pay', label: 'pay' },
      { value: 'refund', label: 'refund' },
    ],
  };

  it.each(['is', 'is any of'])(
    'only omits a literal is for a fixed list operator (%s)',
    async (label) => {
      const item = new QueryClause(
        { ...handlers, operations: [{ value: 'IN', label }] },
        { operation: 'IN', value: ['pay'] },
      );
      const user = renderToolbar([item]);
      expect(Boolean(screen.queryByText(label))).toBe(label !== 'is');
      await user.click(
        screen.getByRole('button', { name: 'Edit Handler filter' }),
      );
      const editor = within(await screen.findByRole('dialog'));
      expect(
        editor.getByRole('heading', {
          name: label === 'is' ? 'Handler' : 'Handler is any of',
        }),
      ).toBeTruthy();
      expect(editor.getByRole('button', { name: 'Select all' })).toBeTruthy();
    },
  );

  it('uses the loaded handler options when the URL filter was created before the catalog arrived', async () => {
    const field = {
      ...handlers,
      operations: [{ value: 'IN' as const, label: 'is' }],
    };
    const initial = new QueryClause(
      { ...field, options: [] },
      { operation: 'IN', value: ['pay'] },
    );
    const user = renderToolbar([initial], {}, [field]);
    await user.click(
      screen.getByRole('button', { name: 'Edit Handler filter' }),
    );
    const editor = within(await screen.findByRole('dialog'));
    expect(editor.getByText('pay')).toBeTruthy();
    expect(editor.getByText('refund')).toBeTruthy();
    expect(editor.getByRole('button', { name: 'Select all' })).toBeTruthy();
  });

  it('uses the current single-select options even when the applied rule came from an older catalog', async () => {
    const options = [{ value: 'any', label: 'any' }];
    const initial = new QueryClause(
      { ...rule.schema, options },
      { operation: 'EQUALS', value: 'any' },
    );
    const field = {
      ...rule.schema,
      options: [...options, { value: 'acme.Cart', label: 'acme.Cart' }],
    };
    const user = renderToolbar([initial], {}, [field]);
    await user.click(screen.getByRole('button', { name: 'Edit Rule filter' }));
    await user.click(await screen.findByText('acme.Cart'));
    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.getByText('acme.Cart')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Edit Rule filter' }));
    expect(
      within(await screen.findByRole('dialog')).getByText('any'),
    ).toBeTruthy();
  });

  it.each(['STRING', 'STRING_LIST'] as const)(
    'keeps a stale %s filter removable when the catalog is empty',
    async (type) => {
      const item = new QueryClause(
        { ...service.schema, type, options: [] },
        {
          operation: 'EQUALS',
          value: type === 'STRING' ? 'missing' : ['missing'],
        },
      );
      const user = renderToolbar([item]);
      await user.click(
        screen.getByRole('button', { name: 'Edit Service filter' }),
      );
      const editor = within(await screen.findByRole('dialog'));
      expect(editor.getByText('No options available')).toBeTruthy();
      expect(editor.queryByRole('menu')).toBeNull();
      await user.click(editor.getByRole('button', { name: 'Remove' }));
      expect(
        screen.queryByRole('button', { name: 'Edit Service filter' }),
      ).toBeNull();
    },
  );

  const selectedHandler = new QueryClause(
    {
      ...handlers,
      operations: [
        { value: 'IN', label: 'is' },
        { value: 'NOT_IN', label: 'is not' },
      ],
    },
    { operation: 'IN', value: ['pay'] },
  );

  it('stops showing Any when the catalog grows beyond the selected values', () => {
    const item = new QueryClause(selectedHandler.schema, {
      operation: 'IN',
      value: ['pay', 'refund'],
    });
    renderToolbar([item], {}, [
      {
        ...selectedHandler.schema,
        options: [...handlers.options, { value: 'settle', label: 'settle' }],
      },
    ]);
    expect(screen.getByText('pay, refund')).toBeTruthy();
    expect(screen.queryByText('Any')).toBeNull();
  });

  it('allows clearing a saved value that has disappeared from the catalog', async () => {
    const item = new QueryClause(selectedHandler.schema, {
      operation: 'IN',
      value: ['removed', 'pay'],
    });
    const onSubmit = vi.fn();
    const user = renderToolbar([item], { onSubmit });
    await user.click(
      screen.getByRole('button', { name: 'Edit Handler filter' }),
    );
    const editor = within(await screen.findByRole('dialog'));
    await user.click(
      editor.getByRole('menuitemcheckbox', { name: 'removed', checked: true }),
    );
    await user.click(editor.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith('pay'));
    await user.click(
      screen.getByRole('button', { name: 'Edit Handler filter' }),
    );
    expect(
      within(await screen.findByRole('dialog')).queryByText('removed'),
    ).toBeNull();
  });

  it('drops the chip when the last selection is cleared without a URL round trip', async () => {
    const user = renderToolbar([selectedHandler]);
    await user.click(
      screen.getByRole('button', { name: 'Edit Handler filter' }),
    );
    const editor = within(await screen.findByRole('dialog'));
    await user.click(editor.getByRole('menuitemcheckbox', { name: 'pay' }));
    await user.click(editor.getByRole('button', { name: 'Done' }));
    expect(
      screen.queryByRole('button', { name: 'Edit Handler filter' }),
    ).toBeNull();
  });

  it('applies the last list option selected with Enter when the menu closes', async () => {
    const onSubmit = vi.fn();
    const user = renderToolbar([selectedHandler], { onSubmit });
    await user.click(
      screen.getByRole('button', { name: 'Edit Handler filter' }),
    );
    const editor = within(await screen.findByRole('dialog'));
    await user.click(editor.getByRole('radio', { name: 'is not' }));
    editor.getByRole('menuitemcheckbox', { name: 'refund' }).focus();
    await user.keyboard('{Enter}');
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith('pay, refund'));
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(screen.getByText('is not')).toBeTruthy();
  });

  it.each(['button', 'shortcut'])(
    'selects only available handlers with the select-all %s',
    async (method) => {
      const item = new QueryClause(selectedHandler.schema, {
        operation: 'IN',
        value: ['removed'],
      });
      const onSubmit = vi.fn();
      const user = renderToolbar([item], { onSubmit });
      await user.click(
        screen.getByRole('button', { name: 'Edit Handler filter' }),
      );
      const editor = within(await screen.findByRole('dialog'));
      expect(
        editor.getByRole('menuitemcheckbox', {
          name: 'removed',
          checked: true,
        }),
      ).toBeTruthy();
      if (method === 'button') {
        await user.click(editor.getByRole('button', { name: 'Select all' }));
      } else {
        editor.getByRole('menuitemcheckbox', { name: 'pay' }).focus();
        await user.keyboard('{Control>}a{/Control}');
      }
      expect(
        editor.getAllByRole('menuitemcheckbox', { checked: true }),
      ).toHaveLength(2);
      expect(editor.queryByText('removed')).toBeNull();
      await user.click(editor.getByRole('button', { name: 'Done' }));
      await waitFor(() => expect(onSubmit).toHaveBeenCalledWith('pay, refund'));
    },
  );

  it('applies every list value when using the select-all shortcut', async () => {
    const onSubmit = vi.fn();
    const user = renderToolbar([selectedHandler], { onSubmit });
    await user.click(
      screen.getByRole('button', { name: 'Edit Handler filter' }),
    );
    const editor = within(await screen.findByRole('dialog'));
    editor.getByRole('menuitemcheckbox', { name: 'pay' }).focus();
    await user.keyboard('{Control>}a{/Control}');
    await user.click(editor.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith('pay, refund'));
  });

  it('keeps the field, operators and bulk selection together for lists', async () => {
    const user = renderToolbar([selectedHandler]);
    expect(screen.getByText('is')).toBeTruthy();
    await user.click(
      screen.getByRole('button', { name: 'Edit Handler filter' }),
    );
    const editor = within(await screen.findByRole('dialog'));
    expect(editor.getByRole('heading', { name: 'Handler' })).toBeTruthy();
    await user.click(editor.getByRole('radio', { name: 'is not' }));
    await user.click(editor.getByRole('button', { name: 'Select all' }));
    expect(editor.getByRole('button', { name: 'Deselect all' })).toBeTruthy();
    await user.click(editor.getByRole('button', { name: 'Done' }));
    expect(screen.getByText('is not')).toBeTruthy();
    expect(screen.getByText('pay, refund')).toBeTruthy();
  });
});

const clearAll = { name: 'Clear all filters' };

describe('AddFilterTrigger toolbar', () => {
  it.each(['chip', 'Remove', 'empty value'])(
    'submits once when removing a filter via %s',
    async (action) => {
      const onSubmit = vi.fn();
      const user = renderToolbar([service], { onSubmit });
      if (action === 'chip') {
        await user.click(
          screen.getByRole('button', { name: 'Remove Service filter' }),
        );
      } else {
        await user.click(
          screen.getByRole('button', { name: 'Edit Service filter' }),
        );
        if (action === 'empty value') {
          await user.clear(await screen.findByDisplayValue('Checkout'));
          await user.click(screen.getByRole('button', { name: 'Done' }));
        } else {
          await user.click(screen.getByRole('button', { name: 'Remove' }));
        }
      }
      await waitFor(() => expect(onSubmit).toHaveBeenCalledWith(undefined));
      expect(onSubmit).toHaveBeenCalledTimes(1);
    },
  );

  it.each([
    { input: '', expected: undefined },
    { input: '0', expected: '0' },
  ])(
    'submits the correct filter for numeric input "$input"',
    async ({ input, expected }) => {
      const backoffs = new QueryClause(
        {
          id: 'num_errors',
          label: 'Backoffs',
          type: 'NUMBER',
          operations: [{ value: 'GREATER_THAN', label: 'more than' }],
        },
        { operation: 'GREATER_THAN', value: 5 },
      );
      const onSubmit = vi.fn();
      const user = renderToolbar([backoffs], { onSubmit });
      await user.click(
        screen.getByRole('button', { name: 'Edit Backoffs filter' }),
      );
      const field = await screen.findByDisplayValue('5');
      await user.clear(field);
      if (input) await user.type(field, input);
      await user.click(screen.getByRole('button', { name: 'Done' }));
      await waitFor(() => expect(onSubmit).toHaveBeenCalledWith(expected));
      expect(onSubmit).toHaveBeenCalledTimes(1);
    },
  );

  it.each(['Done', 'Enter'])(
    'submits the new value once on %s',
    async (action) => {
      const onSubmit = vi.fn();
      const user = renderToolbar([service], { onSubmit });
      await user.click(
        screen.getByRole('button', { name: 'Edit Service filter' }),
      );
      const input = await screen.findByDisplayValue('Checkout');
      await user.clear(input);
      await user.type(input, 'acme.Cart');
      if (action === 'Enter') await user.keyboard('{Enter}');
      else await user.click(screen.getByRole('button', { name: 'Done' }));
      await waitFor(() => expect(onSubmit).toHaveBeenCalledWith('acme.Cart'));
      expect(onSubmit).toHaveBeenCalledTimes(1);
    },
  );

  it('lets the user switch the operator without losing the key', async () => {
    const key = new QueryClause(
      {
        id: 'key',
        label: 'Key',
        type: 'STRING',
        operations: [
          { value: 'EQUALS', label: 'is' },
          { value: 'CONTAINS', label: 'contains' },
        ],
      },
      { operation: 'EQUALS', value: 'case.100' },
    );
    const user = renderToolbar([key]);
    await user.click(screen.getByRole('button', { name: 'Edit Key filter' }));
    await user.click(await screen.findByRole('radio', { name: 'contains' }));
    expect(screen.getByDisplayValue('case.100')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.getByText('contains')).toBeTruthy();
    expect(screen.getByText('case.100')).toBeTruthy();
  });

  it('keeps the applied chip stable while editing and reveals a saved exclusion on reopen', async () => {
    const key = new QueryClause(
      {
        id: 'key',
        label: 'Object key',
        type: 'STRING',
        operations: [
          { value: 'EQUALS', label: 'is' },
          { value: 'NOT_EQUALS', label: 'is not' },
          { value: 'CONTAINS', label: 'contains' },
          { value: 'NOT_CONTAINS', label: 'does not contain' },
        ],
      },
      { operation: 'EQUALS', value: 'customer-4' },
    );
    const user = renderToolbar([key]);
    const edit = screen.getByRole('button', { name: 'Edit Object key filter' });
    const chip = screen.getByText('customer-4').closest('[data-chip]')!;
    const original = chip.textContent;
    await user.click(edit);
    await user.click(await screen.findByRole('radio', { name: 'contains' }));
    expect(screen.getAllByRole('radio')).toHaveLength(2);
    expect(chip.textContent).toBe(original);
    const input = screen.getByRole('textbox');
    await user.clear(input);
    await user.type(input, 'acme.customer-4');
    await user.click(screen.getByRole('button', { name: 'More operators' }));
    await user.click(screen.getByRole('radio', { name: 'does not contain' }));
    expect(chip.isConnected).toBe(true);
    expect(chip.textContent).toBe(original);
    expect(screen.getByDisplayValue('acme.customer-4')).toBe(input);
    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(chip.textContent).toContain('does not contain');
    expect(chip.textContent).toContain('acme.customer-4');
    await user.click(edit);
    expect(
      await screen.findByRole('radio', {
        name: 'does not contain',
        checked: true,
      }),
    ).toBeTruthy();
    await user.click(screen.getByRole('radio', { name: 'is' }));
    await user.click(screen.getByRole('textbox'));
    await user.keyboard('{Enter}');
    expect(chip.textContent).not.toContain('does not contain');
    await user.click(edit);
    expect(
      await screen.findByRole('button', { name: 'More operators' }),
    ).toBeTruthy();
    expect(screen.getAllByRole('radio')).toHaveLength(2);
  });

  it('groups null checks after comparisons without changing the default Scope operator', async () => {
    const scope = new QueryClause({
      id: 'scope',
      label: 'Scope',
      type: 'STRING',
      operations: [
        { value: 'IS NULL', label: 'is null' },
        { value: 'IS NOT NULL', label: 'is not null' },
        { value: 'EQUALS', label: 'is', description: 'Match the entire scope' },
        { value: 'CONTAINS', label: 'contains' },
        { value: 'NOT_CONTAINS', label: 'does not contain' },
      ],
    });
    const user = renderToolbar([scope]);
    await user.click(screen.getByRole('button', { name: 'Edit Scope filter' }));
    const group = await screen.findByRole('radiogroup', {
      name: 'Scope operator',
    });
    expect(
      within(group)
        .getAllByRole('radio')
        .map((option) => (option as HTMLInputElement).value),
    ).toEqual(['EQUALS', 'CONTAINS', 'NOT_CONTAINS', 'IS NULL', 'IS NOT NULL']);
    expect(
      screen.getByRole('radio', { name: 'is null', checked: true }),
    ).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
    await user.click(screen.getByRole('radio', { name: 'contains' }));
    await user.type(await screen.findByRole('textbox'), 'eu.west');
    await user.click(screen.getByRole('radio', { name: 'does not contain' }));
    expect(screen.getByDisplayValue('eu.west')).toBeTruthy();
    await user.click(screen.getByRole('radio', { name: 'is not null' }));
    expect(screen.queryByRole('textbox')).toBeNull();
    await user.keyboard('{ArrowRight}');
    await screen.findByRole('textbox');
    expect(document.activeElement).toBe(
      screen.getByRole('radio', { name: 'is', checked: true }),
    );
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('textbox'));
    await user.click(screen.getByRole('radio', { name: 'is not null' }));
    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.getByText('is not null')).toBeTruthy();
  });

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
