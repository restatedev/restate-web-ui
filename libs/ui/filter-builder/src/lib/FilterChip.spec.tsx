import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useMemo, useState } from 'react';
import {
  createMemoryRouter,
  RouterProvider,
  useSearchParams,
} from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import {
  AddQueryTrigger,
  QueryClause,
  QueryBuilder,
  type QueryClauseSchema,
  type QueryClauseType,
  useQueryBuilder,
} from '@restate/ui-query-builder';
import {
  FilterChip,
  ToolbarFilterChip,
  type FilterChipProps,
} from './FilterChip';

const schema = {
  id: 'service',
  label: 'Service',
  operations: [{ value: 'EQUALS', label: 'is' }],
  type: 'STRING',
} satisfies QueryClauseSchema<QueryClauseType>;

function renderChip(props: Partial<FilterChipProps> = {}) {
  const clause = new QueryClause(schema, {
    operation: 'EQUALS',
    value: 'Checkout',
  });
  const router = createMemoryRouter([
    {
      path: '/',
      element: (
        <FilterChip item={clause} appearance="light" showRemove {...props} />
      ),
    },
  ]);
  return render(<RouterProvider router={router} />);
}

function FilterBuilderHarness() {
  const initialClauses = useMemo(
    () => [
      new QueryClause(schema, {
        operation: 'EQUALS',
        value: 'Checkout',
      }),
    ],
    [],
  );
  const query = useQueryBuilder(initialClauses);

  return (
    <QueryBuilder query={query} schema={[schema]} multiple>
      <AddQueryTrigger placeholder="Filter…" title="Filters">
        {(props) => <FilterChip {...props} appearance="light" />}
      </AddQueryTrigger>
    </QueryBuilder>
  );
}

function renderBuilder() {
  const router = createMemoryRouter([
    { path: '/', element: <FilterBuilderHarness /> },
  ]);
  return render(<RouterProvider router={router} />);
}

describe('FilterChip light', () => {
  it('shows only the field and value for a single is operation', () => {
    renderChip({ onRemove: vi.fn() });

    expect(screen.getByText('Service')).toBeTruthy();
    expect(screen.queryByText('is')).toBeNull();
    expect(
      screen
        .getByText('Service')
        .closest('[data-chip]')
        ?.querySelectorAll('[data-chip-segment]'),
    ).toHaveLength(2);
    expect(screen.getByText('Checkout')).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Edit Service filter' }),
    ).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Remove Service filter' }),
    ).toBeTruthy();
  });

  it('ends a clause without a value at its operation', () => {
    const clause = new QueryClause(
      { ...schema, operations: [{ value: 'IS NULL', label: 'is null' }] },
      { operation: 'IS NULL' },
    );
    renderChip({ item: clause });

    const operation = screen
      .getByText('is null')
      .closest('[data-chip-segment]');
    expect(operation?.querySelector('svg')).toBeTruthy();
    expect(
      operation
        ?.closest('[data-chip]')
        ?.querySelectorAll('[data-chip-segment]'),
    ).toHaveLength(2);
  });

  it('opens the editor from the chip overlay', async () => {
    const user = userEvent.setup();
    renderChip();

    await user.click(
      screen.getByRole('button', { name: 'Edit Service filter' }),
    );

    expect(await screen.findByRole('textbox')).toBeTruthy();
    const editor = within(screen.getByRole('dialog'));
    expect(editor.getByRole('heading', { name: 'Service' })).toBeTruthy();
    expect(editor.queryByText('is')).toBeNull();
  });

  it('discards an edited or empty toolbar value on Escape without submitting', async () => {
    const user = userEvent.setup();
    const onUpdate = vi.fn(),
      onRemove = vi.fn();
    const form = document.createElement('form');
    form.requestSubmit = vi.fn();
    renderChip({
      operationPicker: 'tabs',
      onUpdate,
      onRemove,
      formRef: { current: form },
    });
    for (const text of ['Other', '']) {
      await user.click(
        screen.getByRole('button', { name: 'Edit Service filter' }),
      );
      const input = await screen.findByDisplayValue('Checkout');
      await user.clear(input);
      if (text) await user.type(input, text);
      await user.keyboard('{Escape}');
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(screen.getByText('Checkout')).toBeTruthy();
    }
    expect(onUpdate).not.toHaveBeenCalled();
    expect(onRemove).not.toHaveBeenCalled();
    expect(form.requestSubmit).not.toHaveBeenCalled();
  });

  it('removes the filter without opening the editor', async () => {
    const user = userEvent.setup();
    const onRemove = vi.fn();
    renderChip({ onRemove });

    await user.click(
      screen.getByRole('button', { name: 'Remove Service filter' }),
    );

    expect(onRemove).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('keeps the editor mounted while its value is updated', async () => {
    const user = userEvent.setup();
    renderBuilder();

    await user.click(
      screen.getByRole('button', { name: 'Edit Service filter' }),
    );
    const input = await screen.findByRole('textbox');
    await user.type(input, 'x');

    expect(screen.getByRole('textbox')).toBe(input);
    expect((input as HTMLInputElement).value).toBe('Checkoutx');
  });
});

it.each([
  { changed: 'service', restored: 'Cart', scope: 'us' },
  { changed: 'scope', restored: 'Checkout', scope: 'eu' },
])(
  'discards an unfinished edit on Back when $changed changes without resubmitting',
  async ({ restored, scope }) => {
    const user = userEvent.setup();
    const onUpdate = vi.fn();
    const requestSubmit = vi.fn();
    const form = document.createElement('form');
    form.requestSubmit = requestSubmit;
    function ServiceFilter() {
      const [params] = useSearchParams();
      return (
        <ToolbarFilterChip
          item={
            new QueryClause(schema, {
              operation: 'EQUALS',
              value: params.get('service') ?? '',
            })
          }
          formRef={{ current: form }}
          onUpdate={onUpdate}
        />
      );
    }
    const router = createMemoryRouter(
      [{ path: '/', element: <ServiceFilter /> }],
      {
        initialEntries: [
          `/?service=${restored}&scope=${scope}`,
          '/?service=Checkout&scope=us',
        ],
      },
    );
    render(<RouterProvider router={router} />);
    await user.click(
      screen.getByRole('button', { name: 'Edit Service filter' }),
    );
    const input = await screen.findByDisplayValue('Checkout');
    await user.clear(input);
    await user.type(input, 'draft-3');
    await act(() =>
      router.navigate(router.state.location.search, { replace: true }),
    );
    expect(screen.getByDisplayValue('draft-3')).toBe(input);
    await act(() => router.navigate(-1));
    expect(screen.getByDisplayValue(restored)).toBe(input);
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await act(() => router.navigate(1));
    expect(router.state.location.search).toBe('?service=Checkout&scope=us');
    expect(screen.getByText('Checkout')).toBeTruthy();
    expect(onUpdate).not.toHaveBeenCalled();
    expect(requestSubmit).not.toHaveBeenCalled();
  },
);

const created = {
  id: 'created_at',
  label: 'Created',
  operations: [
    { value: 'BEFORE', label: 'before' },
    { value: 'AFTER', label: 'after' },
    { value: 'BETWEEN', label: 'between' },
  ],
  type: 'DATE',
} satisfies QueryClauseSchema<QueryClauseType>;

function DateChipHarness({
  initial,
  onUpdate,
}: {
  initial: QueryClause<QueryClauseType>;
  onUpdate: (item: QueryClause<QueryClauseType>) => void;
}) {
  const [item, setItem] = useState(initial);
  return (
    <FilterChip
      item={item}
      appearance="light"
      onUpdate={(next) => {
        setItem(next);
        onUpdate(next);
      }}
    />
  );
}

async function openDateChip(value: QueryClause<'DATE'>['value']) {
  const user = userEvent.setup();
  const onUpdate = vi.fn();
  const router = createMemoryRouter([
    {
      path: '/',
      element: (
        <DateChipHarness
          initial={new QueryClause(created, value)}
          onUpdate={onUpdate}
        />
      ),
    },
  ]);
  render(<RouterProvider router={router} />);
  await user.click(screen.getByRole('button', { name: 'Edit Created filter' }));
  const from = await screen.findByRole('textbox', { name: 'From' });
  return { user, onUpdate, from };
}

describe('FilterChip date editor', () => {
  it('reads typed wording as a quick range', async () => {
    const { user } = await openDateChip({
      operation: 'AFTER',
      value: 'now-1h',
    });

    await user.type(
      screen.getByRole('searchbox', { name: 'Search time ranges' }),
      'last 3 days',
    );

    expect(screen.getByText('Last 3 days')).toBeTruthy();
    expect(screen.queryByText(/Older than/)).toBeNull();
  });

  it('applies From on Enter', async () => {
    const { user, onUpdate, from } = await openDateChip({
      operation: 'AFTER',
      value: 'now-1h',
    });

    await user.clear(from);
    await user.type(from, 'now-2d');
    expect(onUpdate).not.toHaveBeenCalled();
    await user.keyboard('{Enter}');

    await waitFor(() =>
      expect(screen.queryByRole('textbox', { name: 'From' })).toBeNull(),
    );
    expect(String(onUpdate.mock.lastCall?.[0])).toBe(
      '{"operation":"AFTER","value":"now-2d"}',
    );
  });

  it('stays open while From cannot be read', async () => {
    const { user, from } = await openDateChip({
      operation: 'AFTER',
      value: 'now-1h',
    });

    await user.clear(from);
    await user.type(from, '2026-11-25 1');
    expect(from.getAttribute('aria-invalid')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Done' }));

    expect(screen.getByRole('textbox', { name: 'From' })).toBe(from);
    expect(from.getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByText(/Can't read this/)).toBeTruthy();
  });

  it('keeps the applied range when an unreadable draft is dismissed', async () => {
    const start = new Date(2026, 10, 25);
    const end = new Date(2026, 10, 26, 23, 59, 59, 999);
    const { user, onUpdate, from } = await openDateChip({
      operation: 'BETWEEN',
      value: { start, end },
    });

    await user.clear(from);
    await user.type(from, 'x');
    await user.click(document.body);

    await waitFor(() =>
      expect(screen.queryByRole('textbox', { name: 'From' })).toBeNull(),
    );
    expect(onUpdate).not.toHaveBeenCalled();
  });

  it('does not start a range at now', async () => {
    const { user, onUpdate, from } = await openDateChip({
      operation: 'AFTER',
      value: 'now-1d',
    });
    const to = screen.getByRole('textbox', { name: 'To' });

    await user.clear(from);
    await user.type(from, 'now');
    await user.type(to, '2099-01-01{Enter}');

    expect(screen.getByText('Must be before now.')).toBeTruthy();
    expect(from.getAttribute('aria-invalid')).toBe('true');
    expect(onUpdate).not.toHaveBeenCalled();
  });

  it('says which bound is out of order', async () => {
    const { user, onUpdate } = await openDateChip({
      operation: 'AFTER',
      value: 'now-1d',
    });
    const to = screen.getByRole('textbox', { name: 'To' });

    await user.type(to, 'now-2d{Enter}');

    expect(screen.getByText('Must be after From.')).toBeTruthy();
    expect(onUpdate).not.toHaveBeenCalled();
  });

  it('closes on Escape from the search box and from From', async () => {
    const first = await openDateChip({ operation: 'AFTER', value: 'now-1h' });
    await first.user.keyboard('{Escape}');
    await waitFor(() =>
      expect(screen.queryByRole('textbox', { name: 'From' })).toBeNull(),
    );

    await first.user.click(
      screen.getByRole('button', { name: 'Edit Created filter' }),
    );
    const from = await screen.findByRole('textbox', { name: 'From' });
    await first.user.click(from);
    await first.user.keyboard('{Escape}');
    await waitFor(() =>
      expect(screen.queryByRole('textbox', { name: 'From' })).toBeNull(),
    );
  });

  it('shows no error while retyping a field that was left before', async () => {
    const { user, from } = await openDateChip({
      operation: 'AFTER',
      value: 'now-1h',
    });
    const to = screen.getByRole('textbox', { name: 'To' });

    await user.click(from);
    await user.click(to);
    await user.click(from);
    await user.clear(from);
    await user.type(from, '2026-11-25 1');

    expect(from.getAttribute('aria-invalid')).toBeNull();
  });

  it('fills the field that has focus from the calendar', async () => {
    const { user } = await openDateChip({
      operation: 'AFTER',
      value: 'now-1h',
    });

    await user.tab();
    expect(screen.getByRole('application', { name: /^From day/ })).toBeTruthy();
    await user.tab();
    expect(screen.getByRole('application', { name: /^To day/ })).toBeTruthy();
  });

  it('keeps the end of a picked day when From changes', async () => {
    const end = new Date(2026, 11, 1, 23, 59, 59, 999);
    const { user, onUpdate, from } = await openDateChip({
      operation: 'BETWEEN',
      value: { start: new Date(2026, 10, 28), end },
    });

    await user.clear(from);
    await user.type(from, '2026-11-27');
    await user.tab();

    expect(onUpdate.mock.lastCall?.[0].value.value).toEqual({
      start: new Date(2026, 10, 27),
      end,
    });
  });
});
