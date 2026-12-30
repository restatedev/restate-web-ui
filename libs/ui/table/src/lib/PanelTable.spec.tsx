import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { useContext } from 'react';
import { MemoryRouter, useLocation } from 'react-router';
import {
  Button,
  Collection,
  CollectionRendererContext,
  DefaultCollectionRenderer,
  Menu,
  MenuItem,
  MenuTrigger,
  Popover,
} from 'react-aria-components';
import { EmptyState } from '@restate/ui-empty-state';
import { vi } from 'vitest';
import { columnKey } from './keys';
import { Cell, Row } from './Row';
import {
  PanelTable,
  type PanelTableColumn,
  type PanelTableProps,
} from './PanelTable';
import { PanelTableQuickOpenCaption } from './PanelTableQuickOpen';

class ResizeObserverMock implements ResizeObserver {
  disconnect = vi.fn();
  observe = vi.fn();
  unobserve = vi.fn();
}

function stubResizeObservers() {
  const observers: {
    callback: ResizeObserverCallback;
    targets: Element[];
  }[] = [];
  vi.stubGlobal(
    'ResizeObserver',
    class extends ResizeObserverMock {
      targets: Element[] = [];
      override observe = vi.fn((target: Element) => {
        this.targets.push(target);
      });
      constructor(callback: ResizeObserverCallback) {
        super();
        observers.push({ callback, targets: this.targets });
      }
    },
  );
  return (target: Element) => {
    const matching = observers.filter(({ targets }) =>
      targets.includes(target),
    );
    const observer = matching[0];
    if (!observer) throw new Error('Element was not observed');
    return {
      targets: observer.targets,
      notify: (entries: ResizeObserverEntry[] = []) =>
        matching.forEach(({ callback }) =>
          callback(entries, new ResizeObserver(() => undefined)),
        ),
    };
  };
}

function overflowHeader(headerScroll: HTMLElement) {
  Object.defineProperties(headerScroll, {
    scrollWidth: { configurable: true, value: 900 },
    clientWidth: { configurable: true, value: 400 },
  });
  act(() => {
    fireEvent.scroll(headerScroll);
  });
}

describe('PanelTable', () => {
  beforeAll(() => {
    globalThis.ResizeObserver = ResizeObserverMock;
  });

  it('renders a sticky toolbar below the column header and before the caption', () => {
    render(
      <PanelTable
        aria-label="Items"
        columns={[{ id: 'name', name: 'Name', isRowHeader: true }]}
        items={[{ id: 'one', name: 'One' }]}
        toolbar={<button type="button">Filter items</button>}
        toolbarWrapperClassName="custom-toolbar-wrapper"
        toolbarClassName="custom-toolbar"
        caption={<div>Table notice</div>}
        renderCell={(row) => <Cell>{row.name}</Cell>}
      />,
    );

    const toolbar = screen.getByRole('toolbar', { name: 'Items tools' });
    const caption = screen.getByText('Table notice');

    expect(toolbar.parentElement?.className).toContain('sticky');
    expect(toolbar.parentElement?.className).toContain(
      'custom-toolbar-wrapper',
    );
    expect(toolbar.className).toContain('custom-toolbar');
    expect(
      toolbar.compareDocumentPosition(caption) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it.each([
    ['loading', { isLoading: true }],
    ['empty', {}],
    ['error', { error: new Error('Unavailable') }],
  ])('keeps its toolbar visible when the body is %s', (_, state) => {
    render(
      <PanelTable
        aria-label="Items"
        columns={[{ id: 'name', name: 'Name', isRowHeader: true }]}
        items={[]}
        toolbar={<button type="button">Go to instance</button>}
        renderCell={(row: { id: string; name: string }) => (
          <Cell>{row.name}</Cell>
        )}
        {...state}
      />,
    );

    expect(screen.getByRole('button', { name: 'Go to instance' })).toBeTruthy();
  });

  it('scopes the height and border of table chips to data cells', () => {
    render(
      <PanelTable
        aria-label="Items"
        columns={[{ id: 'name', name: 'Name', isRowHeader: true }]}
        items={[{ id: 'one', name: 'One' }]}
        toolbar={<button type="button">Filter items</button>}
        renderCell={(row) => <Cell>{row.name}</Cell>}
      />,
    );

    const cell = screen.getByText('One');
    const toolbar = screen.getByRole('toolbar');
    for (const style of [
      '[--chip-height-sm:1.375rem]',
      '[--chip-border-base:var(--background-color-raised)]',
      '[--chip-border-shadow:none]',
    ]) {
      expect(cell.classList).toContain(style);
      expect(toolbar.classList).not.toContain(style);
    }
  });

  it('right-aligns numeric headers and values while keeping IDs left-aligned', () => {
    render(
      <PanelTable
        aria-label="Orders"
        columns={[
          { id: 'id', name: 'ID', isRowHeader: true },
          { id: 'count', name: 'Count', numeric: true },
        ]}
        items={[{ id: '123', count: 42 }]}
        renderCell={(row, column) =>
          column.id === 'count' ? (
            <Cell numeric>{row.count}</Cell>
          ) : (
            <Cell>{row.id}</Cell>
          )
        }
      />,
    );

    const headers = within(
      screen.getByRole('grid', { name: 'Orders columns' }),
    );
    const countHeader = headers.getByRole('columnheader', { name: /^Count\b/ });
    const idHeader = headers.getByRole('columnheader', { name: /^ID\b/ });
    expect(countHeader.querySelector('.justify-end')).toBeTruthy();
    expect(idHeader.querySelector('.justify-end')).toBeNull();

    const count = screen.getByText('42');
    expect(count.classList.contains('text-right')).toBe(true);
    expect(count.classList.contains('tabular-nums')).toBe(true);
    expect(screen.getByText('123').classList.contains('text-right')).toBe(
      false,
    );
  });

  it('right-aligns numeric loading bars even after the selection column', () => {
    render(
      <PanelTable
        aria-label="Orders"
        columns={[
          { id: 'id', name: 'ID', isRowHeader: true },
          { id: 'amount', name: 'Amount', numeric: true },
        ]}
        items={[]}
        isLoading
        numOfRows={1}
        selectionMode="multiple"
        renderCell={() => <Cell />}
      />,
    );

    const table = screen.getByRole('grid', { name: 'Orders' });
    const bars = Array.from(
      table.querySelectorAll<HTMLElement>('tbody [style*="animation"]'),
    );
    expect(bars.map((bar) => bar.closest('.justify-end') !== null)).toEqual([
      false,
      true,
    ]);
  });

  it('draws loading bars in columns without a label, but not under a button', () => {
    render(
      <PanelTable
        aria-label="Result"
        columns={[
          { id: 'value', name: 'Loading', hideLabel: true, isRowHeader: true },
          { id: 'actions', name: 'Actions', hideLabel: true, width: 40 },
        ]}
        items={[]}
        isLoading
        numOfRows={1}
        renderCell={() => <Cell />}
      />,
    );

    const table = screen.getByRole('grid', { name: 'Result' });
    expect(table.querySelectorAll('tbody [style*="animation"]')).toHaveLength(
      1,
    );
  });

  it('searches row headers returned by a cell component', () => {
    function NameCell({ label }: { label: string }) {
      return <Cell>{label}</Cell>;
    }
    render(
      <PanelTable
        aria-label="Names"
        items={[
          { id: 'one', name: 'Alex' },
          { id: 'two', name: 'Bob' },
        ]}
        columns={[{ id: 'name', name: 'Name', isRowHeader: true }]}
        renderCell={(row) => <NameCell label={row.name} />}
      />,
    );
    const first = screen.getByText('Alex').closest<HTMLElement>('[role=row]')!;
    act(() => first.focus());
    fireEvent.keyDown(first, { key: 'b' });
    expect(document.activeElement).toBe(
      screen.getByText('Bob').closest('[role=row]'),
    );
  });

  it('renders its virtualized body in the page flow by default', () => {
    const items = Array.from({ length: 20 }, (_, index) => ({
      id: `item-${index}`,
      name: `Item ${index}`,
    }));
    const onSelectionChange = vi.fn();

    render(
      <PanelTable
        aria-label="Items"
        columns={[{ id: 'name', name: 'Name', isRowHeader: true }]}
        items={items}
        selectionMode="multiple"
        selectedKeys={new Set(['item-0'])}
        onSelectionChange={onSelectionChange}
        estimatedRowHeight={44}
        renderCell={(row) => <Cell>{row.name}</Cell>}
      />,
    );

    const table = screen.getByRole('grid', { name: 'Items' });
    const headerTable = screen.getByRole('grid', { name: 'Items columns' });
    const bodyContainer = table.parentElement;

    expect(table.tagName).toBe('DIV');
    expect(bodyContainer?.className).toContain('overflow-x-auto');
    expect(bodyContainer?.className).toContain('overflow-y-hidden');
    expect(bodyContainer?.className).not.toContain('max-h-');
    expect(
      bodyContainer?.closest('.react-aria-ResizableTableContainer'),
    ).toBeNull();
    expect(headerTable.querySelectorAll('[role="row"]')).toHaveLength(1);
    const selectAll = headerTable.querySelector<HTMLInputElement>(
      'input[type="checkbox"]',
    );
    expect(selectAll).not.toBeNull();
    if (!selectAll) throw new Error('Select-all checkbox was not rendered');
    expect(selectAll.indeterminate).toBe(true);
    fireEvent.click(selectAll);
    expect(onSelectionChange).toHaveBeenLastCalledWith(
      new Set(items.map((item) => item.id)),
    );
  });

  it('leaves disabled rows out of select-all and row actions', () => {
    const items = [
      { id: 'one', name: 'One' },
      { id: 'two', name: 'Two' },
      { id: 'three', name: 'Three' },
    ];
    const onSelectionChange = vi.fn();
    const onRowAction = vi.fn();

    render(
      <PanelTable
        aria-label="Items"
        columns={[{ id: 'name', name: 'Name', isRowHeader: true }]}
        items={items}
        selectionMode="multiple"
        selectedKeys={new Set()}
        disabledKeys={['two']}
        onSelectionChange={onSelectionChange}
        onRowAction={onRowAction}
        renderCell={(row) => <Cell>{row.name}</Cell>}
      />,
    );

    expect(
      screen.getByRole('row', { name: /Two/ }).getAttribute('aria-disabled'),
    ).toBe('true');
    fireEvent.click(screen.getByText('Two'));
    expect(onRowAction).not.toHaveBeenCalled();

    const selectAll = screen
      .getByRole('grid', { name: 'Items columns' })
      .querySelector<HTMLInputElement>('input[type="checkbox"]');
    if (!selectAll) throw new Error('Select-all checkbox was not rendered');
    fireEvent.click(selectAll);
    expect(onSelectionChange).toHaveBeenLastCalledWith(
      new Set(['one', 'three']),
    );
  });

  it('renders an empty body without virtualization', () => {
    const renderTable = (items: { id: string; name: string }[]) => (
      <PanelTable
        aria-label="Items"
        columns={[{ id: 'name', name: 'Name', isRowHeader: true }]}
        items={items}
        caption={<div>Table notice</div>}
        emptyPlaceholder={<div>No items</div>}
        renderCell={(row) => <Cell>{row.name}</Cell>}
      />
    );
    const { rerender } = render(renderTable([{ id: 'one', name: 'One' }]));

    expect(screen.getByRole('grid', { name: 'Items' }).tagName).toBe('DIV');

    rerender(renderTable([]));

    expect(screen.getByRole('grid', { name: 'Items' }).tagName).toBe('TABLE');
    expect(screen.getByText('No items')).toBeTruthy();
    expect(screen.getByText('Table notice')).toBeTruthy();
  });

  it('keeps notices and quick open in caption flow before the data grid', () => {
    render(
      <PanelTable
        aria-label="Items"
        columns={[{ id: 'name', name: 'Name', isRowHeader: true }]}
        items={[{ id: 'one', name: 'One' }]}
        bodyHeadingHeight={0}
        caption={
          <PanelTableQuickOpenCaption
            notice={[
              <div key="partial">Partial results</div>,
              <div key="filtered">Filtered results</div>,
            ]}
          >
            <button type="button">Go to item</button>
          </PanelTableQuickOpenCaption>
        }
        renderCell={(row) => <Cell>{row.name}</Cell>}
      />,
    );

    const partial = screen.getByText('Partial results');
    const filtered = screen.getByText('Filtered results');
    const quickOpen = screen.getByRole('button', { name: 'Go to item' });
    const dataGrid = screen.getByRole('grid', { name: 'Items' });
    const caption = quickOpen.closest('[data-panel-table-quick-open-caption]');
    const spacerHeader = dataGrid.querySelector('[role="rowgroup"]');

    expect(
      partial.compareDocumentPosition(filtered) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      filtered.compareDocumentPosition(quickOpen) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(caption).not.toBeNull();
    if (!caption) throw new Error('Quick-open caption was not rendered');
    expect(
      caption.compareDocumentPosition(dataGrid) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(caption.className).not.toContain('sticky');
    expect(caption.className).not.toContain('absolute');
    expect(caption.className).not.toContain('-mb-');
    expect(caption.className).toContain('mb-1');
    expect(spacerHeader?.className).toContain(
      'h-(--panel-table-body-heading-height)',
    );
    const bodyScroll = dataGrid.closest('[data-panel-table-body-scroll]');
    expect(bodyScroll).not.toBeNull();
    expect(bodyScroll?.getAttribute('style')).toContain(
      '--panel-table-body-heading-height: 0px',
    );
    expect(bodyScroll?.contains(caption)).toBe(false);
    expect(screen.queryByRole('toolbar', { name: 'Items tools' })).toBeNull();
  });

  it('shows where columns are cut off', () => {
    render(
      <PanelTable
        aria-label="Items"
        columns={[{ id: 'name', name: 'Name', isRowHeader: true }]}
        items={[{ id: 'one', name: 'One' }]}
        renderCell={(row) => <Cell>{row.name}</Cell>}
      />,
    );
    const headerScroll = screen.getByRole('grid', { name: 'Items columns' })
      .parentElement?.parentElement;
    const bodyFrame = screen
      .getByRole('grid', { name: 'Items' })
      .closest('[data-panel-table-body-scroll]')?.parentElement;
    if (!headerScroll || !bodyFrame) throw new Error('Table was not rendered');
    const fades = () => bodyFrame.querySelectorAll(':scope > [aria-hidden]');

    expect(
      screen.queryByRole('button', { name: 'Scroll table right' }),
    ).toBeNull();
    expect(fades()).toHaveLength(0);
    expect(headerScroll.parentElement?.hasAttribute('data-scroll-end')).toBe(
      false,
    );

    overflowHeader(headerScroll);

    expect(
      screen.getByRole('button', { name: 'Scroll table right' }),
    ).toBeTruthy();
    expect(
      screen.queryByRole('button', { name: 'Scroll table left' }),
    ).toBeNull();
    expect(fades()).toHaveLength(1);
    expect(headerScroll.parentElement?.hasAttribute('data-scroll-end')).toBe(
      true,
    );
    expect(headerScroll.className).toContain('in-data-scroll-end:mask-r-from-');
  });

  it('shows no scroll cue on an empty table', () => {
    const { container } = render(
      <PanelTable
        aria-label="Items"
        columns={[{ id: 'name', name: 'Name', isRowHeader: true }]}
        items={[] as { id: string; name: string }[]}
        renderCell={(row) => <Cell>{row.name}</Cell>}
      />,
    );
    const headerScroll = screen.getByRole('grid', { name: 'Items columns' })
      .parentElement?.parentElement;
    const bodyFrame = container.querySelector(
      '[data-panel-table-body-scroll]',
    )?.parentElement;
    if (!headerScroll || !bodyFrame) throw new Error('Table was not rendered');

    overflowHeader(headerScroll);

    expect(
      screen.queryByRole('button', { name: 'Scroll table right' }),
    ).toBeNull();
    expect(headerScroll.parentElement?.hasAttribute('data-scroll-end')).toBe(
      false,
    );
    expect(bodyFrame.querySelectorAll(':scope > [aria-hidden]')).toHaveLength(
      0,
    );
  });

  describe('row ids that match column ids', () => {
    const columns = [
      { id: 'name', name: 'Name', isRowHeader: true },
      { id: 'health', name: 'Health' },
      { id: 'invocations', name: 'Invocations' },
      { id: 'created_at', name: 'Created at' },
      { id: 'deployment', name: 'Deployment' },
    ];

    it.each(
      [
        'name',
        'health',
        'invocations',
        'created_at',
        'deployment',
        '__panel_table_spacer_left__',
        '__panel_table_spacer_right__',
      ].flatMap((id) => [
        [id, true],
        [id, false],
      ]),
    )('renders a row with id %s (virtualized: %s)', (id, virtualized) => {
      expect(() =>
        render(
          <PanelTable
            aria-label="Services"
            columns={columns}
            items={[
              { id: 'other', name: 'Other' },
              { id, name: id },
            ]}
            virtualized={virtualized}
            renderCell={(row, col) => (
              <Cell>{col.id === 'name' ? row.name : null}</Cell>
            )}
          />,
        ),
      ).not.toThrow();
    });

    it.each(
      Array.from({ length: 25 }, (_, index) => `react-aria-${index}`).flatMap(
        (id) => [
          [id, true],
          [id, false],
        ],
      ),
    )(
      'renders a row with auto-generated key %s (virtualized: %s)',
      (id, virtualized) => {
        const items = [
          ...Array.from({ length: 8 }, (_, index) => ({
            id: `item-${index}`,
            name: `Item ${index}`,
          })),
          { id, name: id },
        ];

        expect(() =>
          render(
            <PanelTable
              aria-label="Services"
              columns={columns}
              items={items}
              selectionMode="multiple"
              treeColumn="name"
              expandedKeys={new Set(items.map((item) => item.id))}
              virtualized={virtualized}
              renderCell={(row, col) => (
                <Cell>{col.id === 'name' ? row.name : null}</Cell>
              )}
              renderChildRows={(row, tableColumns) => (
                <Collection items={[{ id: `${row.id}\u0000child` }]}>
                  {(child) => (
                    <Row id={child.id} columns={tableColumns} hasLeadingCell>
                      {(col) => <Cell key={col.id} />}
                    </Row>
                  )}
                </Collection>
              )}
            />,
          ),
        ).not.toThrow();
      },
    );
  });

  it('reports sort changes with the original column id', () => {
    const onSortChange = vi.fn();

    render(
      <PanelTable
        aria-label="Items"
        columns={[
          { id: 'name', name: 'Name', isRowHeader: true, allowsSorting: true },
          { id: 'created_at', name: 'Created at', allowsSorting: true },
        ]}
        items={[{ id: 'one', name: 'One' }]}
        sortDescriptor={{ column: 'name', direction: 'ascending' }}
        onSortChange={onSortChange}
        renderCell={(row) => <Cell>{row.name}</Cell>}
      />,
    );

    const headerTable = screen.getByRole('grid', { name: 'Items columns' });
    const [nameHeader, createdAtHeader] = Array.from(
      headerTable.querySelectorAll<HTMLElement>('[role="columnheader"]'),
    ).filter((header) => header.textContent?.trim());

    expect(nameHeader?.getAttribute('aria-sort')).toBe('ascending');
    if (!createdAtHeader) throw new Error('Created at header was not rendered');
    fireEvent.click(createdAtHeader);
    expect(onSortChange).toHaveBeenLastCalledWith({
      column: 'created_at',
      direction: 'ascending',
    });
  });

  describe('saved column widths', () => {
    const STORAGE_KEY = 'items-col-widths';

    const itemsTable = (columns: PanelTableColumn[]) => (
      <PanelTable
        aria-label="Items"
        columns={columns}
        items={[{ id: 'one', name: 'One' }]}
        columnWidthsStorageKey={STORAGE_KEY}
        renderCell={(row) => <Cell>{row.name}</Cell>}
      />
    );

    const headerTable = () =>
      screen.getByRole('grid', { name: 'Items columns' });
    const columnHeader = (name: RegExp) =>
      within(headerTable()).getByRole('columnheader', { name });
    const resizers = () =>
      headerTable().querySelectorAll<HTMLInputElement>('input[type="range"]');

    beforeEach(() => {
      localStorage.clear();
    });

    it.each([undefined, STORAGE_KEY])(
      'renders columns named like object properties (storage key: %s)',
      (columnWidthsStorageKey) => {
        render(
          <PanelTable
            aria-label="Items"
            columns={[
              { id: 'constructor', name: 'constructor' },
              { id: 'toString', name: 'toString' },
              { id: '__proto__', name: '__proto__' },
              { id: 'ordinary', name: 'ordinary' },
            ]}
            items={[{ id: 'one', name: 'One' }]}
            columnWidthsStorageKey={columnWidthsStorageKey}
            renderCell={(row) => <Cell>{row.name}</Cell>}
          />,
        );

        expect(columnHeader(/constructor/).style.width).not.toBe('');
        expect(resizers()).toHaveLength(4);
      },
    );

    it('resizes the last content column with the keyboard and resets only this table', () => {
      localStorage.setItem('other-table', '{"id":120}');
      render(
        itemsTable([
          { id: 'name', name: 'Name', isRowHeader: true },
          { id: 'created_at', name: 'Created at', defaultWidth: 150 },
          { id: 'actions', name: 'Actions', width: 40, hideLabel: true },
        ]),
      );
      expect(columnHeader(/Actions/).style.width).toBe('40px');
      const handle = resizers()[1]!;
      fireEvent.keyDown(handle, { key: 'Enter' });
      fireEvent.keyDown(handle, { key: 'ArrowRight' });
      fireEvent.keyDown(handle, { key: 'Enter' });
      expect(columnHeader(/Created at/).style.width).toBe('160px');
      expect(
        within(headerTable()).queryByRole('columnheader', { name: /Actions/ }),
      ).toBeNull();
      fireEvent.click(
        screen.getByRole('button', { name: 'Reset column widths' }),
      );
      expect(columnHeader(/Created at/).style.width).toBe('150px');
      expect(columnHeader(/Actions/).style.width).toBe('40px');
      expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
      expect(localStorage.getItem('other-table')).toBe('{"id":120}');
    });

    it('keeps identity, actions, and the active sort visible when the other columns are hidden', async () => {
      const table = (
        <MemoryRouter>
          <PanelTable
            aria-label="Items"
            allowColumnSelection
            columnWidthsStorageKey={STORAGE_KEY}
            columns={[
              { id: 'name', name: 'Name', isRowHeader: true },
              { id: 'status', name: 'Status' },
              { id: 'created_at', name: 'Created at', allowsSorting: true },
              { id: 'actions', name: 'Actions', width: 40, hideLabel: true },
            ]}
            items={[{ id: 'one' }]}
            sortDescriptor={{ column: 'created_at', direction: 'descending' }}
            onSortChange={vi.fn()}
            renderCell={(_, column) => <Cell>{column.id + '-value'}</Cell>}
          />
        </MemoryRouter>
      );
      localStorage.setItem(STORAGE_KEY, '{"status":220}');
      const { unmount } = render(table);
      fireEvent.click(screen.getByRole('button', { name: 'Columns' }));
      const status = await screen.findByRole('menuitemcheckbox', {
        name: 'Status',
      });
      expect(
        screen
          .getByRole('menuitemcheckbox', { name: 'Created at' })
          .getAttribute('aria-disabled'),
      ).toBe('true');
      fireEvent.click(status);
      expect(screen.queryByText('status-value')).toBeNull();
      expect(screen.getByText('created_at-value')).toBeTruthy();
      expect(screen.getByText('name-value')).toBeTruthy();
      expect(screen.getByText('actions-value')).toBeTruthy();
      fireEvent.click(
        screen.getByRole('menuitem', { name: 'Reset column widths' }),
      );
      expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
      unmount();
      render(table);
      expect(screen.queryByText('status-value')).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Columns' }));
      fireEvent.click(
        await screen.findByRole('menuitem', { name: 'Show all columns' }),
      );
      expect(screen.getByText('status-value')).toBeTruthy();
    });

    it('lets a controlled picker change the first and sorted columns without storing visibility', async () => {
      const onChange = vi.fn();
      const options = [
        { id: 'name', name: 'Name' },
        { id: 'created_at', name: 'Created at', allowsSorting: true },
        { id: 'status', name: 'Status' },
      ];
      const table = (selected: string[]) => (
        <MemoryRouter>
          <PanelTable
            aria-label="Items"
            columnWidthsStorageKey={STORAGE_KEY}
            columnSelection={{
              options,
              selected,
              onChange: (keys) => onChange([...keys]),
            }}
            columns={[
              ...options
                .filter(({ id }) => selected.includes(id))
                .map((column, i) => ({ ...column, isRowHeader: i === 0 })),
              { id: 'actions', name: 'Actions', width: 40, hideLabel: true },
            ]}
            items={[{ id: 'one' }]}
            sortDescriptor={{ column: 'created_at', direction: 'descending' }}
            onSortChange={vi.fn()}
            renderCell={(_, column) => <Cell>{column.id + '-value'}</Cell>}
          />
        </MemoryRouter>
      );
      localStorage.setItem(STORAGE_KEY, '{"name":220}');
      localStorage.setItem(STORAGE_KEY + ':hidden', '["name"]');
      const { rerender } = render(table(['name', 'created_at']));
      expect(columnHeader(/Name/).style.width).toBe('220px');
      fireEvent.click(screen.getByRole('button', { name: 'Columns' }));
      const option = (name: string) =>
        screen.getByRole('menuitemcheckbox', { name });
      await screen.findByRole('menuitemcheckbox', { name: 'Name' });
      expect(screen.queryByText('Show all columns')).toBeNull();
      expect(
        screen.queryByRole('menuitemcheckbox', { name: 'Actions' }),
      ).toBeNull();
      expect(option('Status').getAttribute('aria-checked')).toBe('false');
      fireEvent.click(option('Name'));
      expect(onChange).toHaveBeenLastCalledWith(['created_at']);
      rerender(table(['created_at']));
      expect(option('Name').getAttribute('aria-checked')).toBe('false');
      fireEvent.click(option('Status'));
      expect(onChange).toHaveBeenLastCalledWith(['created_at', 'status']);
      rerender(table(['created_at', 'status']));
      fireEvent.click(option('Created at'));
      expect(onChange).toHaveBeenLastCalledWith(['status']);
      rerender(table(['status']));
      expect(option('Status').getAttribute('aria-disabled')).toBe('true');
      expect(option('Created at').getAttribute('aria-checked')).toBe('false');
      fireEvent.click(
        screen.getByRole('menuitem', { name: 'Reset column widths' }),
      );
      expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
      expect(localStorage.getItem(STORAGE_KEY + ':hidden')).toBe('["name"]');
      expect(onChange).toHaveBeenCalledTimes(3);
    });

    it('temporarily reveals a hidden sort column and keeps saved layouts separate across tabs', () => {
      const table = (storageKey: string, sorted: boolean) => (
        <PanelTable
          aria-label="Items"
          allowColumnSelection
          columnWidthsStorageKey={storageKey}
          columns={[
            { id: 'name', name: 'Name', isRowHeader: true },
            { id: 'status', name: 'Status', allowsSorting: true },
          ]}
          items={[{ id: 'one' }]}
          sortDescriptor={
            sorted ? { column: 'status', direction: 'descending' } : undefined
          }
          onSortChange={vi.fn()}
          renderCell={(_, column) => <Cell>{column.id + '-value'}</Cell>}
        />
      );
      localStorage.setItem(STORAGE_KEY + ':hidden', '["status"]');
      localStorage.setItem(STORAGE_KEY, '{"status":220}');
      localStorage.setItem('other-table', '{"status":160}');
      const { rerender } = render(table(STORAGE_KEY, false));
      expect(screen.queryByText('status-value')).toBeNull();
      rerender(table(STORAGE_KEY, true));
      expect(columnHeader(/Status/).style.width).toBe('220px');
      rerender(table('other-table', false));
      expect(columnHeader(/Status/).style.width).toBe('160px');
      rerender(table(STORAGE_KEY, false));
      expect(screen.queryByText('status-value')).toBeNull();
    });

    it('saves only the column that was resized', () => {
      render(
        itemsTable([
          { id: 'name', name: 'Name', isRowHeader: true, defaultWidth: 200 },
          { id: 'created_at', name: 'Created at', defaultWidth: 150 },
          { id: 'target', name: 'Target' },
          { id: 'actions', name: 'Actions', width: 40, hideLabel: true },
        ]),
      );

      const createdAtResizer = resizers()[1];
      if (!createdAtResizer)
        throw new Error('Created at resizer was not rendered');

      fireEvent.keyDown(createdAtResizer, { key: 'Enter' });
      fireEvent.keyDown(createdAtResizer, { key: 'ArrowRight' });
      expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
      fireEvent.keyDown(createdAtResizer, { key: 'Enter' });

      expect(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}')).toEqual({
        created_at: 160,
      });
    });

    it('starts from the saved width when the table mounts again', () => {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ created_at: 300 }));

      render(
        itemsTable([
          { id: 'name', name: 'Name', isRowHeader: true, defaultWidth: 200 },
          { id: 'created_at', name: 'Created at', defaultWidth: 150 },
          { id: 'target', name: 'Target' },
        ]),
      );

      expect(columnHeader(/Created at/).style.width).toBe('300px');
    });

    it('restores saved widths even when a column becomes the last flexible column', () => {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ created_at: 300, target: 500 }),
      );
      const columns: PanelTableColumn[] = [
        { id: 'name', name: 'Name', isRowHeader: true, defaultWidth: 200 },
        { id: 'created_at', name: 'Created at' },
        { id: 'target', name: 'Target' },
        { id: 'actions', name: 'Actions', width: 40, hideLabel: true },
      ];

      const { rerender } = render(itemsTable(columns));

      expect(columnHeader(/Created at/).style.width).toBe('300px');
      expect(columnHeader(/Target/).style.width).toBe('500px');

      rerender(itemsTable(columns.filter(({ id }) => id !== 'target')));

      expect(columnHeader(/Created at/).style.width).toBe('300px');
      expect(resizers()).toHaveLength(2);
    });
  });

  it.each([true, false])(
    'renders child rows of an expanded tree row (virtualized: %s)',
    (virtualized) => {
      render(
        <PanelTable
          aria-label="Items"
          columns={[{ id: 'name', name: 'Name', isRowHeader: true }]}
          items={[{ id: 'parent', name: 'Parent' }]}
          treeColumn="name"
          expandedKeys={new Set(['parent'])}
          virtualized={virtualized}
          renderCell={(row) => <Cell>{row.name}</Cell>}
          renderChildRows={(row, columns) => (
            <Collection
              items={[{ id: `${row.id}-child`, name: `${row.name} child` }]}
            >
              {(child) => (
                <Row id={child.id} columns={columns} hasLeadingCell>
                  {(col) => (
                    <Cell key={col.id}>
                      {col.id === 'name' ? child.name : null}
                    </Cell>
                  )}
                </Row>
              )}
            </Collection>
          )}
        />,
      );

      expect(screen.getByText('Parent child')).toBeTruthy();
    },
  );

  it('observes header columns added after the first render', () => {
    const observerOf = stubResizeObservers();
    const columns = [{ id: 'name', name: 'Name', isRowHeader: true }];
    const props = {
      'aria-label': 'Items',
      items: [{ id: 'one', name: 'One' }],
      renderCell: (row: { id: string; name: string }) => (
        <Cell>{row.name}</Cell>
      ),
    };

    const { rerender } = render(<PanelTable {...props} columns={columns} />);
    rerender(
      <PanelTable
        {...props}
        columns={[...columns, { id: 'status', name: 'Status' }]}
      />,
    );

    const headerTable = screen.getByRole('grid', { name: 'Items columns' });
    const nameHeader = headerTable.querySelector('th');
    if (!nameHeader) throw new Error('Name header was not rendered');
    const header = observerOf(nameHeader);
    const statusHeader = Array.from(headerTable.querySelectorAll('th')).find(
      (th) => th.textContent === 'Status',
    );
    if (!statusHeader) throw new Error('Status header was not rendered');
    expect(header.targets).not.toContain(statusHeader);

    act(() => header.notify());

    expect(header.targets).toContain(statusHeader);
    vi.unstubAllGlobals();
  });

  it('scrolls the header and the body together from either side', () => {
    render(
      <PanelTable
        aria-label="Items"
        columns={[
          { id: 'name', name: 'Name', isRowHeader: true },
          { id: 'status', name: 'Status' },
        ]}
        items={[{ id: 'one', name: 'One' }]}
        renderCell={(row) => <Cell>{row.name}</Cell>}
      />,
    );
    const header = screen
      .getByRole('grid', { name: 'Items columns' })
      .closest<HTMLElement>('.overflow-x-auto');
    const body = screen
      .getByRole('grid', { name: 'Items' })
      .closest<HTMLElement>('[data-panel-table-body-scroll]');
    if (!header || !body) throw new Error('Scroll containers were not found');

    header.scrollLeft = 120;
    fireEvent.scroll(header);
    expect(body.scrollLeft).toBe(120);

    header.scrollLeft = 150;
    fireEvent.scroll(body);
    expect(header.scrollLeft).toBe(150);
    fireEvent.scroll(header);
    expect(body.scrollLeft).toBe(150);

    body.scrollLeft = 40;
    fireEvent.scroll(body);
    expect(header.scrollLeft).toBe(40);
  });

  it('keeps the header scroll position when the body is replaced', () => {
    const props = {
      'aria-label': 'Items',
      columns: [
        { id: 'name', name: 'Name', isRowHeader: true },
        { id: 'status', name: 'Status' },
      ],
      renderCell: (row: { id: string; name: string }) => (
        <Cell>{row.name}</Cell>
      ),
    };
    const { rerender } = render(
      <PanelTable {...props} items={[{ id: 'one', name: 'One' }]} />,
    );
    const header = screen
      .getByRole('grid', { name: 'Items columns' })
      .closest<HTMLElement>('.overflow-x-auto');
    if (!header) throw new Error('Header scroll container was not found');

    header.scrollLeft = 120;
    fireEvent.scroll(header);
    rerender(<PanelTable {...props} items={[]} />);
    rerender(<PanelTable {...props} items={[{ id: 'two', name: 'Two' }]} />);

    const body = screen
      .getByRole('grid', { name: 'Items' })
      .closest<HTMLElement>('[data-panel-table-body-scroll]');
    expect(header.scrollLeft).toBe(120);
    expect(body?.scrollLeft).toBe(120);
  });

  it.each([
    [
      'the last column is flexible',
      [
        { id: 'name', name: 'Name', isRowHeader: true },
        { id: 'status', name: 'Status' },
        { id: 'created_at', name: 'Created at' },
      ],
      ['Name', 'Status', 'Created at'],
    ],
    [
      'fixed columns follow',
      [
        { id: 'name', name: 'Name', isRowHeader: true },
        { id: 'size', name: 'Size', width: 96 },
        { id: 'status', name: 'Status' },
        { id: 'actions', name: 'Actions', width: 40 },
      ],
      ['Name', 'Status'],
    ],
    [
      'pixel default widths follow',
      [
        { id: 'name', name: 'Name', isRowHeader: true },
        { id: 'inbox', name: 'Inbox', defaultWidth: 220 },
        { id: 'holder', name: 'Holder', defaultWidth: '2fr' as const },
        { id: 'acquired', name: 'Acquired', defaultWidth: 150 },
      ],
      ['Name', 'Inbox', 'Holder', 'Acquired'],
    ],
  ])(
    'shows a resize handle on each non-fixed data column when %s',
    (_, columns, resizable) => {
      render(
        <PanelTable
          aria-label="Items"
          columns={columns}
          items={[{ id: 'one', name: 'One' }]}
          renderCell={(row) => <Cell>{row.name}</Cell>}
        />,
      );
      const headerTable = screen.getByRole('grid', { name: 'Items columns' });

      expect(
        Array.from(headerTable.querySelectorAll('th'))
          .filter((th) => th.querySelector('input[aria-label="Resizer"]'))
          .map((th) => th.textContent),
      ).toEqual(resizable);
    },
  );

  it('moves live body columns with the header while a column is resized and static ones once it ends', () => {
    const observerOf = stubResizeObservers();
    render(
      <PanelTable
        aria-label="Items"
        columns={[
          { id: 'name', name: 'Name', isRowHeader: true },
          { id: 'status', name: 'Status' },
        ]}
        items={Array.from({ length: 30 }, (_, index) => ({
          id: `row-${index}`,
          name: `Row ${index}`,
        }))}
        renderCell={(row) => <Cell>{row.name}</Cell>}
      />,
    );
    const headerTable = screen.getByRole('grid', { name: 'Items columns' });
    const body = screen.getByRole('grid', { name: 'Items' });
    const [nameHeader, statusHeader] = Array.from(
      headerTable.querySelectorAll('th'),
    );
    const resizer = headerTable.querySelector(
      'input[aria-label="Resizer"]',
    )?.parentElement;
    if (!nameHeader || !statusHeader || !resizer) {
      throw new Error('Header columns were not rendered');
    }
    const rects = new Map<Element, Pick<DOMRect, 'left' | 'width'>>([
      [headerTable, { left: 100, width: 300 }],
      [nameHeader, { left: 100, width: 120 }],
      [statusHeader, { left: 220, width: 180 }],
    ]);
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
      function (this: Element) {
        return { left: 0, width: 0, ...rects.get(this) } as DOMRect;
      },
    );
    const rowOf = (name: string) => {
      const row = screen
        .getAllByText(name)[0]
        ?.closest<HTMLElement>('[role=row]');
      if (!row) throw new Error(`Row ${name} was not rendered`);
      return row;
    };
    const wrapperWidth = (name: string, colIndex: number) =>
      rowOf(name).querySelector<HTMLElement>(`[aria-colindex="${colIndex}"]`)
        ?.style.width;

    expect(rowOf('Row 0').closest('[data-static-row]')).toBeNull();
    expect(rowOf('Row 29').closest('[data-static-row]')).not.toBeNull();
    const staticWidth = wrapperWidth('Row 29', 3);

    act(() => {
      fireEvent.pointerDown(resizer, { pointerId: 1, button: 0, clientX: 0 });
      fireEvent.pointerMove(document, { pointerId: 1, clientX: 40 });
    });
    const firstHeader = headerTable.querySelector('th');
    if (!firstHeader) throw new Error('Header cells were not rendered');
    observerOf(firstHeader).notify();

    expect(
      body.querySelector<HTMLElement>('[role=columnheader][aria-colindex="2"]')
        ?.style.width,
    ).toBe('120px');
    expect(wrapperWidth('Row 0', 2)).toBe('120px');
    expect(wrapperWidth('Row 0', 3)).toBe('180px');
    expect(wrapperWidth('Row 29', 3)).toBe(staticWidth);

    act(() => {
      fireEvent.pointerUp(document, { pointerId: 1, clientX: 40 });
    });

    expect(wrapperWidth('Row 0', 3)).toBe('180px');
    expect(wrapperWidth('Row 29', 2)).toBe('120px');
    expect(wrapperWidth('Row 29', 3)).toBe('180px');
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });
});

describe('PanelTable windowed', () => {
  const items = Array.from({ length: 30 }, (_, index) => ({
    id: `item-${index}`,
    name: `Item ${index}`,
  }));
  const rowOf = (name: string) => {
    const row = screen.getByText(name).closest<HTMLElement>('[role=row]');
    if (!row) throw new Error(`Row ${name} was not rendered`);
    return row;
  };
  const isStatic = (name: string) =>
    rowOf(name).closest('[data-static-row]') !== null;
  const settle = () =>
    act(() => new Promise((resolve) => setTimeout(resolve, 200)));
  const renderWindowed = (
    props: Partial<PanelTableProps<(typeof items)[number]>> = {},
  ) => (
    <PanelTable
      aria-label="Items"
      columns={[{ id: 'name', name: 'Name', isRowHeader: true }]}
      items={items}
      selectionMode="multiple"
      estimatedRowHeight={44}
      renderCell={(row) => <Cell>{row.name}</Cell>}
      {...props}
    />
  );

  beforeAll(() => {
    globalThis.ResizeObserver = ResizeObserverMock;
  });

  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(
      function (this: HTMLElement) {
        return this.hasAttribute('data-index') ? 44 : 0;
      },
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('shows the selection on rows rendered as static markup', async () => {
    const { rerender } = render(
      renderWindowed({ selectedKeys: new Set(['item-26']) }),
    );

    expect(isStatic('Item 26')).toBe(true);
    expect(rowOf('Item 26').getAttribute('aria-selected')).toBe('true');
    expect(rowOf('Item 27').getAttribute('aria-selected')).toBe('false');

    rerender(renderWindowed({ selectedKeys: new Set(['item-27']) }));
    await settle();

    expect(rowOf('Item 26').getAttribute('aria-selected')).toBe('false');
    expect(rowOf('Item 27').getAttribute('aria-selected')).toBe('true');
  });

  it('renders the rows of the first viewport as live rows from the start', () => {
    render(renderWindowed());

    expect(isStatic('Item 0')).toBe(false);
    expect(isStatic('Item 17')).toBe(false);
    expect(isStatic('Item 29')).toBe(true);
  });

  it('turns rows near the viewport into live rows once scrolling settles', async () => {
    render(renderWindowed());
    expect(isStatic('Item 29')).toBe(true);

    act(() => {
      vi.spyOn(window, 'scrollY', 'get').mockReturnValue(600);
      window.dispatchEvent(new Event('scroll'));
    });

    await waitFor(() => expect(isStatic('Item 29')).toBe(false), {
      timeout: 3000,
    });
  });

  it('shows row actions on hover and while a control inside the row has focus', () => {
    render(
      renderWindowed({
        selectionMode: 'none',
        onRowAction: vi.fn(),
        renderCell: (row) => (
          <Cell>
            <button type="button">{row.name}</button>
          </Cell>
        ),
      }),
    );
    const row = rowOf('Item 1');
    fireEvent.pointerOver(row, { pointerType: 'mouse' });
    expect(row.hasAttribute('data-hovered')).toBe(true);
    fireEvent.pointerOut(row, { pointerType: 'mouse' });
    expect(row.hasAttribute('data-hovered')).toBe(false);
    act(() => screen.getByText('Item 1').focus());
    expect(row.hasAttribute('data-focus-within')).toBe(true);
    act(() => screen.getByText('Item 2').focus());
    expect(row.hasAttribute('data-focus-within')).toBe(false);
  });

  it('only highlights selectable rows on hover', () => {
    render(renderWindowed({ disabledKeys: ['item-1'] }));
    fireEvent.pointerOver(rowOf('Item 1'), { pointerType: 'mouse' });
    expect(rowOf('Item 1').hasAttribute('data-hovered')).toBe(false);
    fireEvent.pointerOver(rowOf('Item 2'), { pointerType: 'mouse' });
    expect(rowOf('Item 2').hasAttribute('data-hovered')).toBe(true);
  });

  it('turns a static row into a live row when the mouse moves over it', () => {
    render(renderWindowed());

    expect(isStatic('Item 25')).toBe(true);
    fireEvent.pointerOver(rowOf('Item 25'), { pointerType: 'touch' });
    expect(isStatic('Item 25')).toBe(true);

    fireEvent.pointerMove(rowOf('Item 25'), {
      pointerType: 'mouse',
      movementX: 2,
    });
    expect(isStatic('Item 25')).toBe(false);
  });

  it('selects a static row when its checkbox is clicked', () => {
    const onSelectionChange = vi.fn();
    render(renderWindowed({ selectedKeys: new Set(), onSelectionChange }));

    expect(isStatic('Item 25')).toBe(true);
    const checkbox = rowOf('Item 25').querySelector<HTMLInputElement>(
      'input[type="checkbox"]',
    );
    if (!checkbox) throw new Error('Row checkbox was not rendered');
    fireEvent.pointerDown(checkbox, { pointerType: 'mouse' });
    fireEvent.pointerUp(checkbox, { pointerType: 'mouse' });
    fireEvent.click(checkbox, { detail: 1 });

    expect(onSelectionChange).toHaveBeenCalledTimes(1);
    expect([...(onSelectionChange.mock.lastCall?.[0] ?? [])]).toEqual([
      'item-25',
    ]);
    expect(isStatic('Item 25')).toBe(false);
    expect(document.activeElement).toBe(
      rowOf('Item 25').querySelector('input[type="checkbox"]'),
    );
  });

  it.each(['ctrlKey', 'metaKey'] as const)(
    'opens a row address with %s and keeps nested controls independent',
    (key) => {
      const open = vi.spyOn(window, 'open').mockReturnValue(null);
      const inner = vi.fn();
      const select = vi.fn();
      function CurrentPage() {
        const location = useLocation();
        return <output>{location.pathname + location.search}</output>;
      }
      render(
        <MemoryRouter basename="/ui" initialEntries={['/ui/overview']}>
          <CurrentPage />
          {renderWindowed({
            getRowHref: (id) => ({
              pathname: '/services/acme.Cart',
              search: 'id=' + String(id),
            }),
            selectedKeys: new Set(),
            onSelectionChange: select,
            renderCell: (row) => (
              <Cell>
                <span>{row.name}</span>
                <button type="button" onClick={inner}>
                  Open {row.name}
                </button>
              </Cell>
            ),
          })}
        </MemoryRouter>,
      );
      const options = { [key]: true };
      fireEvent.click(screen.getByText('Item 25'), options);
      expect(open).toHaveBeenCalledWith(
        '/ui/services/acme.Cart?id=item-25',
        '_blank',
        'noopener',
      );
      expect(screen.getByText('/overview')).toBeTruthy();
      fireEvent.pointerDown(screen.getByText('Item 1'), {
        pointerType: 'mouse',
        ...options,
      });
      fireEvent.pointerUp(screen.getByText('Item 1'), {
        pointerType: 'mouse',
        ...options,
      });
      fireEvent.click(screen.getByText('Item 1'));
      expect(open).toHaveBeenLastCalledWith(
        '/ui/services/acme.Cart?id=item-1',
        '_blank',
        'noopener',
      );
      expect(screen.getByText('/overview')).toBeTruthy();
      fireEvent.click(screen.getByText('Open Item 25'), options);
      expect(inner).toHaveBeenCalledTimes(1);
      fireEvent.click(
        rowOf('Item 25').querySelector('input[type="checkbox"]')!,
        options,
      );
      expect(open).toHaveBeenCalledTimes(2);
      expect(select).toHaveBeenCalledTimes(1);
      fireEvent.click(screen.getByText('Item 1'));
      expect(screen.getByText('/services/acme.Cart?id=item-1')).toBeTruthy();
    },
  );

  it('runs the action of a static row when the row is clicked', () => {
    const onRowAction = vi.fn();
    render(renderWindowed({ onRowAction }));

    expect(isStatic('Item 25')).toBe(true);
    fireEvent.pointerDown(screen.getByText('Item 25'), {
      pointerType: 'mouse',
    });
    fireEvent.pointerUp(screen.getByText('Item 25'), { pointerType: 'mouse' });
    fireEvent.click(screen.getByText('Item 25'), { detail: 1 });

    expect(onRowAction).toHaveBeenCalledTimes(1);
    expect(onRowAction).toHaveBeenCalledWith('item-25');
    expect(document.activeElement).toBe(screen.getByText('Item 25'));
  });

  it('replays a screen reader click on a static checkbox without moving focus', () => {
    const onSelectionChange = vi.fn();
    render(renderWindowed({ selectedKeys: new Set(), onSelectionChange }));

    const checkbox = rowOf('Item 25').querySelector<HTMLInputElement>(
      'input[type="checkbox"]',
    );
    if (!checkbox) throw new Error('Row checkbox was not rendered');
    fireEvent.click(checkbox);

    expect(onSelectionChange).toHaveBeenCalledTimes(1);
    expect([...(onSelectionChange.mock.lastCall?.[0] ?? [])]).toEqual([
      'item-25',
    ]);
    expect(document.activeElement).toBe(document.body);
  });

  it('keeps rows static while a finger is down in the table', async () => {
    render(renderWindowed());
    fireEvent.pointerDown(screen.getByText('Item 5'), {
      pointerId: 3,
      pointerType: 'touch',
    });

    act(() => {
      vi.spyOn(window, 'scrollY', 'get').mockReturnValue(600);
      window.dispatchEvent(new Event('scroll'));
    });
    for (let step = 0; step < 10; step++) {
      await act(() => new Promise((resolve) => setTimeout(resolve, 60)));
    }
    expect(isStatic('Item 29')).toBe(true);

    fireEvent.pointerUp(window, { pointerId: 3, pointerType: 'touch' });
    await waitFor(() => expect(isStatic('Item 29')).toBe(false), {
      timeout: 3000,
    });
  });

  it('selects a static row on a touch long press instead of running its action', async () => {
    const onRowAction = vi.fn();
    const onSelectionChange = vi.fn();
    render(
      renderWindowed({
        onRowAction,
        selectedKeys: new Set(),
        onSelectionChange,
      }),
    );

    expect(isStatic('Item 25')).toBe(true);
    fireEvent.pointerDown(screen.getByText('Item 25'), {
      pointerId: 4,
      pointerType: 'touch',
    });
    await act(() => new Promise((resolve) => setTimeout(resolve, 600)));
    fireEvent.pointerUp(window, { pointerId: 4, pointerType: 'touch' });
    fireEvent.click(screen.getByText('Item 25'), { detail: 1 });

    expect(onRowAction).not.toHaveBeenCalled();
    expect(onSelectionChange).toHaveBeenCalledTimes(1);
    expect([...(onSelectionChange.mock.lastCall?.[0] ?? [])]).toEqual([
      'item-25',
    ]);
  });

  it('names static row checkboxes like live ones and keeps them out of the tab order', () => {
    render(renderWindowed());

    expect(isStatic('Item 0')).toBe(false);
    expect(isStatic('Item 29')).toBe(true);
    expect(
      screen.getByRole('checkbox', { name: 'Select Item 0' }),
    ).toBeTruthy();
    const staticCheckbox = screen.getByRole('checkbox', {
      name: 'Select Item 29',
    });
    expect(staticCheckbox.getAttribute('tabindex')).toBe('-1');
    expect(staticCheckbox.hasAttribute('aria-readonly')).toBe(false);
    expect(screen.getByRole('row', { name: 'Item 29' })).toBe(rowOf('Item 29'));
  });

  it('leaves links and other controls in static rows to the browser', () => {
    const onRowAction = vi.fn();
    render(
      renderWindowed({
        onRowAction,
        renderCell: (row) => (
          <Cell>
            <a href={`#${row.id}`}>{row.name}</a>
            <span tabIndex={0}>{`${row.name} note`}</span>
          </Cell>
        ),
      }),
    );

    expect(isStatic('Item 25')).toBe(true);
    fireEvent.click(screen.getByText('Item 25'));
    fireEvent.click(screen.getByText('Item 25 note'));

    expect(onRowAction).not.toHaveBeenCalled();
    expect(isStatic('Item 25')).toBe(true);
  });

  it('replays clicks on elements that only take focus from script', () => {
    const onRowAction = vi.fn();
    render(
      renderWindowed({
        onRowAction,
        renderCell: (row) => (
          <Cell>
            <span tabIndex={-1}>{row.name}</span>
          </Cell>
        ),
      }),
    );

    expect(isStatic('Item 25')).toBe(true);
    fireEvent.pointerDown(screen.getByText('Item 25'), {
      pointerType: 'mouse',
    });
    fireEvent.pointerUp(screen.getByText('Item 25'), { pointerType: 'mouse' });
    fireEvent.click(screen.getByText('Item 25'), { detail: 1 });

    expect(onRowAction).toHaveBeenCalledTimes(1);
    expect(onRowAction).toHaveBeenCalledWith('item-25');
  });

  it('moves focus into the clicked cell of a static row without a focus ring', async () => {
    render(
      renderWindowed({
        renderCell: (row) => (
          <Cell>
            <span>{row.name}</span>
            <Button>{`Open ${row.name}`}</Button>
          </Cell>
        ),
      }),
    );

    expect(isStatic('Item 25')).toBe(true);
    fireEvent.pointerDown(screen.getByText('Item 25'), {
      pointerType: 'mouse',
    });
    fireEvent.pointerUp(screen.getByText('Item 25'), { pointerType: 'mouse' });
    fireEvent.click(screen.getByText('Item 25'), { detail: 1 });

    const button = screen.getByRole('button', { name: 'Open Item 25' });
    await waitFor(() => expect(document.activeElement).toBe(button));
    expect(button.hasAttribute('data-focus-visible')).toBe(false);
  });

  it('keeps a static row static while a menu opened from it is open', async () => {
    const onAction = vi.fn();
    render(
      renderWindowed({
        renderCell: (row) => (
          <Cell>
            <span>{row.name}</span>
            <MenuTrigger>
              <Button>{`Actions for ${row.name}`}</Button>
              <Popover>
                <Menu onAction={(key) => onAction(row.id, key)}>
                  <MenuItem id="kill">Kill</MenuItem>
                </Menu>
              </Popover>
            </MenuTrigger>
          </Cell>
        ),
      }),
    );

    expect(isStatic('Item 25')).toBe(true);
    const trigger = screen.getByRole('button', {
      name: 'Actions for Item 25',
    });
    fireEvent.pointerDown(trigger, { pointerType: 'touch' });
    fireEvent.pointerUp(trigger, { pointerType: 'touch' });
    fireEvent.click(trigger, { detail: 1 });
    expect(screen.getByRole('menu')).toBeTruthy();

    act(() => {
      vi.spyOn(window, 'scrollY', 'get').mockReturnValue(600);
      window.dispatchEvent(new Event('scroll'));
    });
    for (let step = 0; step < 10; step++) {
      await act(() => new Promise((resolve) => setTimeout(resolve, 60)));
    }
    expect(isStatic('Item 29')).toBe(false);
    expect(isStatic('Item 25')).toBe(true);

    fireEvent.click(screen.getByRole('menuitem', { name: 'Kill' }));
    expect(onAction).toHaveBeenCalledWith('item-25', 'kill');
  });

  it('keeps focus on a control focused in a static row', () => {
    render(
      renderWindowed({
        renderCell: (row) => (
          <Cell>
            <span>{row.name}</span>
            <Button>{`Open ${row.name}`}</Button>
          </Cell>
        ),
      }),
    );
    expect(isStatic('Item 25')).toBe(true);
    const button = screen.getByRole('button', { name: 'Open Item 25' });

    act(() => button.focus());
    expect(document.activeElement).toBe(button);

    act(() => rowOf('Item 1').focus());
    act(() => rowOf('Item 1').blur());
    act(() => button.focus());
    expect(document.activeElement).toBe(button);

    fireEvent.keyDown(button, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(rowOf('Item 26'));
  });

  const renderWithActions = () =>
    renderWindowed({
      columns: [
        { id: 'name', name: 'Name', isRowHeader: true },
        { id: 'actions', name: 'Actions' },
      ],
      renderCell: (row, col) =>
        col.id === 'name' ? (
          <Cell>{row.name}</Cell>
        ) : (
          <Cell>
            <a href={`#${row.id}`}>{`Open ${row.name}`}</a>
            <MenuTrigger>
              <Button>{`Actions for ${row.name}`}</Button>
              <Popover>
                <Menu>
                  <MenuItem id="kill">Kill</MenuItem>
                </Menu>
              </Popover>
            </MenuTrigger>
          </Cell>
        ),
    });

  it('keeps a press on a light cell control from selecting or running its row', () => {
    const onRowAction = vi.fn();
    const onSelectionChange = vi.fn();
    render(
      renderWindowed({
        columns: [
          { id: 'name', name: 'Name', isRowHeader: true },
          { id: 'link', name: 'Link' },
          { id: 'button', name: 'Button' },
        ],
        selectedKeys: new Set(['item-0']),
        onRowAction,
        onSelectionChange,
        renderCell: (row, col) => (
          <Cell>
            {col.id === 'name' ? (
              row.name
            ) : col.id === 'link' ? (
              <a href={`#${row.id}`}>{`Open ${row.name}`}</a>
            ) : (
              <button type="button">{`Run ${row.name}`}</button>
            )}
          </Cell>
        ),
      }),
    );
    const link = screen.getByRole('link', { name: 'Open Item 1' });
    const button = screen.getByRole('button', { name: 'Run Item 1' });
    expect(link.closest('[data-light-cell]')).not.toBeNull();

    for (const control of [link, button]) {
      fireEvent.pointerDown(control, { pointerId: 1, pointerType: 'mouse' });
      fireEvent.mouseDown(control);
      fireEvent.pointerUp(control, { pointerId: 1, pointerType: 'mouse' });
      fireEvent.mouseUp(control);
      fireEvent.click(control, { detail: 1 });
    }

    expect(onRowAction).not.toHaveBeenCalled();
    expect(onSelectionChange).not.toHaveBeenCalled();
  });

  it('moves between the controls of a light cell with arrow keys like a live cell', () => {
    render(renderWithActions());
    const trigger = screen.getByRole('button', { name: 'Actions for Item 1' });
    const link = screen.getByRole('link', { name: 'Open Item 1' });
    expect(trigger.closest('[data-light-cell]')).not.toBeNull();

    fireEvent.pointerDown(link, { pointerId: 1, pointerType: 'mouse' });
    act(() => link.focus());
    fireEvent.pointerUp(link, { pointerId: 1, pointerType: 'mouse' });
    fireEvent.keyDown(link, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(trigger);

    fireEvent.keyDown(trigger, { key: 'ArrowLeft' });
    expect(document.activeElement).toBe(link);

    fireEvent.keyDown(link, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(trigger);

    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(rowOf('Item 2').contains(document.activeElement)).toBe(true);
  });

  it('moves focus from a light cell into its control without scrolling', async () => {
    render(renderWithActions());
    const link = screen.getByRole('link', { name: 'Open Item 1' });
    const focus = vi.spyOn(link, 'focus');

    act(() => link.closest<HTMLElement>('[data-light-cell]')?.focus());

    await waitFor(() =>
      expect(focus).toHaveBeenCalledWith({ preventScroll: true }),
    );
  });

  it('moves ArrowRight from a focused light cell into its first control', () => {
    render(renderWithActions());
    const link = screen.getByRole('link', { name: 'Open Item 1' });
    const cell = link.closest<HTMLElement>('[data-light-cell]');
    fireEvent.pointerDown(link, { pointerId: 1, pointerType: 'mouse' });
    act(() => link.focus());
    fireEvent.pointerUp(link, { pointerId: 1, pointerType: 'mouse' });
    act(() => cell?.focus());
    const focus = vi.spyOn(link, 'focus');

    fireEvent.keyDown(cell as HTMLElement, { key: 'ArrowRight' });

    expect(document.activeElement).toBe(link);
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
  });

  it('keeps the controls of a focused light cell in place while focus is outside the table', () => {
    render(
      <>
        {renderWithActions()}
        <button type="button">Outside</button>
      </>,
    );
    const link = screen.getByRole('link', { name: 'Open Item 1' });
    fireEvent.pointerDown(link, { pointerId: 1, pointerType: 'mouse' });
    act(() => link.focus());
    fireEvent.pointerUp(link, { pointerId: 1, pointerType: 'mouse' });

    act(() => screen.getByRole('button', { name: 'Outside' }).focus());

    expect(link.isConnected).toBe(true);
    expect(link.closest('[data-light-cell]')).not.toBeNull();
  });

  it('returns focus to the last focused control when focus comes back to its light cell', async () => {
    render(
      <>
        {renderWithActions()}
        <button type="button">Outside</button>
      </>,
    );
    const trigger = screen.getByRole('button', { name: 'Actions for Item 1' });
    const link = screen.getByRole('link', { name: 'Open Item 1' });
    fireEvent.pointerDown(link, { pointerId: 1, pointerType: 'mouse' });
    act(() => link.focus());
    fireEvent.pointerUp(link, { pointerId: 1, pointerType: 'mouse' });
    fireEvent.keyDown(link, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(trigger);

    act(() => screen.getByRole('button', { name: 'Outside' }).focus());
    act(() => trigger.closest<HTMLElement>('[data-light-cell]')?.focus());

    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });

  it('makes a light cell focused with the pointer the tab stop of the table', () => {
    render(renderWithActions());
    const cell = screen
      .getByRole('link', { name: 'Open Item 1' })
      .closest<HTMLElement>('[data-light-cell]');
    expect(cell?.tabIndex).toBe(-1);

    fireEvent.pointerDown(cell as HTMLElement, {
      pointerId: 1,
      pointerType: 'mouse',
    });
    act(() => cell?.focus());
    fireEvent.pointerUp(cell as HTMLElement, {
      pointerId: 1,
      pointerType: 'mouse',
    });

    expect(cell?.isConnected).toBe(true);
    expect(cell?.tabIndex).toBe(0);
  });

  it.each([
    ['primary', 0],
    ['middle', 1],
  ])(
    'keeps the cell pressed with the %s button in place when focus has just left it',
    (_, button) => {
      render(renderWithActions());
      act(() => screen.getByRole('rowheader', { name: 'Item 0' }).focus());
      fireEvent.keyDown(document.activeElement as Element, {
        key: 'ArrowRight',
      });
      const link = screen.getByRole('link', { name: 'Open Item 0' });
      expect(link.closest('[data-light-cell]')).toBeNull();
      fireEvent.keyDown(document.activeElement as Element, {
        key: 'ArrowLeft',
      });
      expect(document.activeElement?.getAttribute('role')).toBe('rowheader');

      fireEvent.pointerDown(link, {
        pointerId: 1,
        pointerType: 'mouse',
        button,
      });

      expect(link.isConnected).toBe(true);
    },
  );

  it.each([
    ['a right-click', { button: 2 }],
    ['a Ctrl+click', { button: 0, ctrlKey: true }],
  ])(
    'moves keyboard focus into a cell after %s without a release',
    (_, press) => {
      render(renderWithActions());
      const cellOf = () =>
        screen
          .getByRole('link', { name: 'Open Item 0' })
          .closest<HTMLElement>('[role=gridcell]');
      act(() => screen.getByRole('rowheader', { name: 'Item 0' }).focus());
      fireEvent.pointerDown(cellOf() as HTMLElement, {
        pointerId: 1,
        pointerType: 'mouse',
        ...press,
      });

      fireEvent.keyDown(document.activeElement as Element, {
        key: 'ArrowRight',
      });

      expect(cellOf()?.contains(document.activeElement)).toBe(true);
    },
  );

  it('keeps a light cell in place when the pointer focuses it', () => {
    render(renderWithActions());
    const cell = screen
      .getByRole('link', { name: 'Open Item 1' })
      .closest<HTMLElement>('[data-light-cell]');
    expect(cell).not.toBeNull();

    fireEvent.pointerDown(cell as HTMLElement, {
      pointerId: 1,
      pointerType: 'mouse',
    });
    act(() => cell?.focus());
    fireEvent.pointerUp(cell as HTMLElement, {
      pointerId: 1,
      pointerType: 'mouse',
    });

    expect(cell?.isConnected).toBe(true);
    expect(cell?.hasAttribute('data-light-cell')).toBe(true);
  });

  it('keeps focus in the first row when ArrowUp has no row to move to', () => {
    render(renderWithActions());
    act(() => screen.getByRole('rowheader', { name: 'Item 0' }).focus());
    fireEvent.keyDown(document.activeElement as Element, {
      key: 'ArrowRight',
    });
    expect(rowOf('Item 0').contains(document.activeElement)).toBe(true);
    expect(document.activeElement?.closest('[data-light-cell]')).toBeNull();

    fireEvent.keyDown(document.activeElement as Element, { key: 'ArrowUp' });

    expect(rowOf('Item 0').contains(document.activeElement)).toBe(true);
  });

  it('returns focus to the menu button of a light cell when its menu closes', async () => {
    render(renderWithActions());
    const trigger = screen.getByRole('button', { name: 'Actions for Item 1' });
    fireEvent.pointerDown(trigger, { pointerId: 1, pointerType: 'mouse' });
    fireEvent.pointerUp(trigger, { pointerId: 1, pointerType: 'mouse' });
    const menu = await screen.findByRole('menu');

    fireEvent.keyDown(menu, { key: 'Escape' });

    await waitFor(() => expect(document.activeElement).toBe(trigger));
    expect(trigger.isConnected).toBe(true);
  });

  it('keeps a static row that holds focus static when the mouse moves over it', () => {
    render(
      renderWindowed({
        renderCell: (row) => (
          <Cell>
            <span>{row.name}</span>
            <Button>{`Open ${row.name}`}</Button>
          </Cell>
        ),
      }),
    );
    const button = screen.getByRole('button', { name: 'Open Item 25' });
    act(() => button.focus());

    fireEvent.pointerMove(rowOf('Item 25'), {
      pointerType: 'mouse',
      movementX: 2,
    });

    expect(isStatic('Item 25')).toBe(true);
    expect(document.activeElement).toBe(button);
  });

  it('keeps a menu open in a static row when rows are added above it', () => {
    const renderWithMenus = (rows: typeof items) =>
      renderWindowed({
        items: rows,
        renderCell: (row) => (
          <Cell>
            <span>{row.name}</span>
            <MenuTrigger>
              <Button>{`Actions for ${row.name}`}</Button>
              <Popover>
                <Menu>
                  <MenuItem id="kill">Kill</MenuItem>
                </Menu>
              </Popover>
            </MenuTrigger>
          </Cell>
        ),
      });
    const { rerender } = render(renderWithMenus(items));
    expect(isStatic('Item 25')).toBe(true);
    const trigger = screen.getByRole('button', {
      name: 'Actions for Item 25',
    });

    act(() => trigger.focus());
    fireEvent.pointerDown(trigger, { pointerType: 'touch' });
    fireEvent.pointerUp(trigger, { pointerType: 'touch' });
    fireEvent.click(trigger, { detail: 1 });
    expect(screen.getByRole('menu')).toBeTruthy();

    rerender(renderWithMenus([{ id: 'item-new', name: 'Item new' }, ...items]));

    expect(screen.getByRole('menu')).toBeTruthy();
    expect(isStatic('Item 25')).toBe(true);
  });

  it('renders the row React Aria focuses while the scroll range is frozen', () => {
    const manyItems = Array.from({ length: 300 }, (_, index) => ({
      id: `item-${index}`,
      name: `Item ${index}`,
    }));
    render(renderWindowed({ items: manyItems }));
    act(() => rowOf('Item 0').focus());

    act(() => {
      vi.spyOn(window, 'scrollY', 'get').mockReturnValue(3000);
      window.dispatchEvent(new Event('scroll'));
    });
    fireEvent.keyDown(rowOf('Item 0'), { key: 'End' });

    expect(document.activeElement).toBe(rowOf('Item 299'));
  });

  const manyItems = Array.from({ length: 300 }, (_, index) => ({
    id: `item-${index}`,
    name: `Item ${index}`,
  }));
  const jumpTo = (scrollY: number) =>
    act(() => {
      vi.spyOn(window, 'scrollY', 'get').mockReturnValue(scrollY);
      window.dispatchEvent(new Event('scroll'));
    });

  it('reuses untouched static rows and cells and restores document order when idle', async () => {
    render(renderWindowed({ items: manyItems, canRecycleRow: () => true }));
    const first = rowOf('Item 0');
    act(() => first.focus());
    jumpTo(4400);
    const header = rowOf('Item 103').querySelector('[role=rowheader]');
    const row = rowOf('Item 103');
    const before = row.getAttribute('aria-rowindex');
    jumpTo(8800);
    expect(document.activeElement).toBe(first);
    const moving = Array.from(
      document.querySelectorAll<HTMLElement>('[data-index]'),
      (el) => Number(el.dataset.index),
    );
    expect(moving).toEqual([...moving].sort((a, b) => a - b));
    expect(row.isConnected).toBe(true);
    expect(header?.isConnected).toBe(true);
    expect(row.getAttribute('aria-rowindex')).not.toBe(before);
    const index = Number(row.getAttribute('aria-rowindex')) - 2;
    expect(header?.textContent).toBe('Item ' + index);
    expect(row.closest('[data-index]')?.getAttribute('data-index')).toBe(
      String(index),
    );
    jumpTo(4400);
    await settle();
    const indexes = Array.from(
      document.querySelectorAll<HTMLElement>('[data-index]'),
      (el) => Number(el.dataset.index),
    );
    expect(indexes).toEqual([...indexes].sort((a, b) => a - b));
    expect(document.activeElement).toBe(first);
  });

  it('applies size changes to the new record after reusing a row', () => {
    const observerOf = stubResizeObservers();
    render(renderWindowed({ items: manyItems, canRecycleRow: () => true }));
    jumpTo(4400);
    const wrapper = rowOf('Item 103').closest<HTMLElement>('[data-index]')!;
    jumpTo(8800);
    const index = Number(wrapper.dataset.index);
    expect(index).not.toBe(103);
    const next = rowOf('Item ' + (index + 1)).closest<HTMLElement>(
      '[data-index]',
    )!;
    const offset = (node: HTMLElement) =>
      Number(node.style.transform.match(/-?\d+/)?.[0]);
    expect(offset(next) - offset(wrapper)).toBe(44);
    act(() =>
      observerOf(wrapper).notify([
        {
          target: wrapper,
          borderBoxSize: [{ inlineSize: 240, blockSize: 96 }],
          contentBoxSize: [],
          devicePixelContentBoxSize: [],
          contentRect: new DOMRect(0, 0, 240, 90),
        },
      ]),
    );
    expect(offset(next) - offset(wrapper)).toBe(96);
    vi.unstubAllGlobals();
  });

  it('keeps focus when inserting data without native moveBefore support', () => {
    const canRecycleRow = () => true;
    const { rerender } = render(renderWindowed({ canRecycleRow }));
    const focused = rowOf('Item 5');
    act(() => focused.focus());
    rerender(
      renderWindowed({
        canRecycleRow,
        items: [{ id: 'new', name: 'New' }, ...items],
      }),
    );
    expect(document.activeElement).toBe(focused);
    expect(focused.getAttribute('aria-rowindex')).toBe('8');
    expect(rowOf('New').getAttribute('aria-rowindex')).toBe('2');
  });

  it('keeps DOM order across overlapping jumps in either direction', () => {
    render(renderWindowed({ items: manyItems, canRecycleRow: () => true }));
    for (const y of [4400, 4520, 4640, 4760, 4570, 4460, 4300]) {
      jumpTo(y);
      const indexes = Array.from(
        document.querySelectorAll<HTMLElement>('[data-index]'),
        (el) => Number(el.dataset.index),
      );
      expect(indexes.length).toBeGreaterThan(10);
      expect(indexes).toEqual([...indexes].sort((a, b) => a - b));
    }
  });

  it('does not reassign an interacted row or a row excluded from recycling', () => {
    render(
      renderWindowed({
        items: manyItems,
        canRecycleRow: (row) => row.id !== 'item-103',
      }),
    );
    jumpTo(4400);
    const excluded = rowOf('Item 103');
    const touched = rowOf('Item 105');
    fireEvent.mouseEnter(touched);
    jumpTo(8800);
    expect(excluded.isConnected).toBe(false);
    expect(touched.isConnected).toBe(false);
    expect(rowOf('Item 205').getAttribute('aria-rowindex')).toBe('207');
  });

  it('keeps stateful content tied to its own record by default', () => {
    render(renderWindowed({ items: manyItems }));
    jumpTo(4400);
    const old = rowOf('Item 103');
    jumpTo(8800);
    expect(old.isConnected).toBe(false);
  });

  it('renders the rows a fast scroll reaches on narrow tables', () => {
    render(renderWindowed({ items: manyItems }));
    expect(screen.queryByText('Item 185')).toBeNull();

    jumpTo(8000);

    expect(screen.queryByText('Item 185')).not.toBeNull();
  });

  const wideTable = () =>
    renderWindowed({
      items: manyItems,
      columns: Array.from({ length: 10 }, (_, index) => ({
        id: `column-${index}`,
        name: `Column ${index}`,
        isRowHeader: index === 0,
      })),
      renderCell: (row, column) => (
        <Cell>{column.id === 'column-0' ? row.name : null}</Cell>
      ),
    });

  it('follows a fast scroll on wide tables while each frame adds few rows', () => {
    render(wideTable());

    for (const scrollY of [650, 1300, 1950, 2600]) jumpTo(scrollY);

    expect(screen.queryByText('Item 70')).not.toBeNull();
    expect(screen.queryByText('Item 95')).toBeNull();
  });

  it('shows stubs while a fast scroll needs more new cells than a frame allows', async () => {
    render(wideTable());
    expect(screen.queryByText('Item 115')).toBeNull();

    jumpTo(5000);

    expect(screen.queryByText('Item 115')).toBeNull();
    await waitFor(() => expect(screen.queryByText('Item 115')).not.toBeNull(), {
      timeout: 3000,
    });
  });

  it('renders static cell content with the default collection renderer', () => {
    function RendererProbe() {
      const renderer = useContext(CollectionRendererContext);
      return renderer === DefaultCollectionRenderer ? 'default' : 'windowed';
    }
    render(
      renderWindowed({
        renderCell: (row) => (
          <Cell>
            <span>{row.name}</span>
            <RendererProbe />
          </Cell>
        ),
      }),
    );

    expect(isStatic('Item 29')).toBe(true);
    expect(rowOf('Item 29').textContent).toBe('Item 29default');
  });

  const parents = items.map((item) => ({
    id: item.id.replace('item', 'parent'),
    name: item.name.replace('Item', 'Parent'),
  }));
  const renderTree = (
    expandedKeys: Set<string>,
    props: Partial<PanelTableProps<(typeof parents)[number]>> = {},
  ) => (
    <PanelTable
      aria-label="Items"
      columns={[{ id: 'name', name: 'Name', isRowHeader: true }]}
      items={parents}
      treeColumn="name"
      expandedKeys={expandedKeys}
      estimatedRowHeight={44}
      renderCell={(row) => <Cell>{row.name}</Cell>}
      renderChildRows={(row, columns) => (
        <Collection
          items={[{ id: `${row.id}-child`, name: `${row.name} child` }]}
        >
          {(child) => (
            <Row id={child.id} columns={columns} hasLeadingCell>
              {(col) => (
                <Cell key={col.id}>
                  {col.id === 'name' ? child.name : null}
                </Cell>
              )}
            </Row>
          )}
        </Collection>
      )}
      {...props}
    />
  );

  it('marks static tree rows as expanded and renders their child rows after them', () => {
    const { rerender } = render(renderTree(new Set(['parent-27'])));

    const parent = rowOf('Parent 27');
    const child = rowOf('Parent 27 child');
    expect(isStatic('Parent 27')).toBe(true);
    expect(isStatic('Parent 27 child')).toBe(true);
    expect(parent.getAttribute('data-expanded')).toBe('true');
    expect(parent.getAttribute('aria-expanded')).toBe('true');
    expect(parent.getAttribute('aria-level')).toBe('1');
    expect(parent.hasAttribute('aria-rowindex')).toBe(false);
    expect(child.getAttribute('aria-level')).toBe('2');
    expect(rowOf('Parent 26').getAttribute('aria-expanded')).toBe('false');
    expect(
      parent.compareDocumentPosition(child) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    rerender(renderTree(new Set()));

    expect(screen.queryByText('Parent 27 child')).toBeNull();
    expect(rowOf('Parent 27').hasAttribute('data-expanded')).toBe(false);
  });

  it('renders the visible rows of a new list as live rows at once', () => {
    const { rerender } = render(renderTree(new Set()));
    const nextParents = parents.map(({ id, name }) => ({
      id: `${id}-next`,
      name: `${name} next`,
    }));

    rerender(renderTree(new Set(), { items: nextParents }));

    expect(isStatic('Parent 0 next')).toBe(false);
    expect(isStatic('Parent 17 next')).toBe(false);
    expect(isStatic('Parent 29 next')).toBe(true);
  });

  it('builds child rows only for expanded rows and still says which can expand', () => {
    const onExpandedChange = vi.fn();
    const builtFor = new Set<string>();
    render(
      renderTree(new Set(['parent-1']), {
        onExpandedChange,
        canExpandRow: (row) => row.id !== 'parent-2',
        renderChildRows: (row, columns) => {
          builtFor.add(row.id);
          return (
            <Row id={`${row.id}-child`} columns={columns} hasLeadingCell>
              {(col) => <Cell key={col.id}>{row.name} child</Cell>}
            </Row>
          );
        },
      }),
    );

    expect([...builtFor]).toEqual(['parent-1']);
    expect(rowOf('Parent 1').getAttribute('aria-expanded')).toBe('true');
    expect(rowOf('Parent 2').hasAttribute('aria-expanded')).toBe(false);
    expect(rowOf('Parent 3').getAttribute('aria-expanded')).toBe('false');

    act(() => rowOf('Parent 3').focus());
    fireEvent.keyDown(rowOf('Parent 3'), { key: 'ArrowRight' });

    expect(onExpandedChange).toHaveBeenCalledTimes(1);
  });

  it('expands a static tree row from its chevron', () => {
    const onExpandedChange = vi.fn();
    render(
      renderTree(new Set(), {
        onExpandedChange,
        renderCell: (row) => (
          <Cell>
            <Button slot="chevron">Toggle</Button>
            {row.name}
          </Cell>
        ),
      }),
    );

    expect(isStatic('Parent 27')).toBe(true);
    const chevron = rowOf('Parent 27').querySelector('button');
    if (!chevron) throw new Error('Chevron was not rendered');
    expect(chevron.getAttribute('aria-label')).toBe('Expand');
    expect(chevron.getAttribute('tabindex')).toBe('-1');
    fireEvent.click(chevron);

    expect(onExpandedChange).toHaveBeenCalledTimes(1);
    expect(onExpandedChange).toHaveBeenLastCalledWith(new Set(['parent-27']));
  });

  it('mounts fewer rows ahead of the viewport when rows have many cells', async () => {
    const rows = Array.from({ length: 160 }, (_, index) => ({
      id: `row-${index}`,
      name: `Row ${index}`,
    }));
    const columnsOf = (count: number) =>
      Array.from({ length: count }, (_, index) => ({
        id: `c${index}`,
        name: `C${index}`,
        isRowHeader: index === 0,
      }));
    const mountedRows = () =>
      screen
        .getByRole('grid', { name: 'Items' })
        .querySelectorAll('[data-index]').length;
    const settledMountedRows = async () => {
      let count = mountedRows();
      for (let unchanged = 0; unchanged < 4;) {
        await act(() => new Promise((resolve) => setTimeout(resolve, 100)));
        const next = mountedRows();
        unchanged = next === count ? unchanged + 1 : 0;
        count = next;
      }
      return count;
    };
    const renderTable = (columnCount: number) =>
      render(
        <PanelTable
          aria-label="Items"
          columns={columnsOf(columnCount)}
          items={rows}
          estimatedRowHeight={44}
          renderCell={(row) => <Cell>{row.name}</Cell>}
        />,
      );

    const narrow = renderTable(1);
    const narrowCount = await settledMountedRows();
    expect(narrowCount).toBeLessThan(75);
    narrow.unmount();

    renderTable(30);
    const wide = await settledMountedRows();
    expect(wide).toBeGreaterThan(30);
    expect(wide).toBeLessThan(narrowCount);
    expect(wide).toBeLessThan(60);
  }, 20_000);

  it('selects every row from the header checkbox', () => {
    const onSelectionChange = vi.fn();
    render(renderWindowed({ selectedKeys: new Set(), onSelectionChange }));

    const selectAll = screen
      .getByRole('grid', { name: 'Items columns' })
      .querySelector<HTMLInputElement>('input[type="checkbox"]');
    if (!selectAll) throw new Error('Select-all checkbox was not rendered');
    fireEvent.click(selectAll);

    expect(onSelectionChange).toHaveBeenLastCalledWith(
      new Set(items.map((item) => item.id)),
    );
  });
});

describe('PanelTable column windowing', () => {
  const items = Array.from({ length: 30 }, (_, index) => ({
    id: `item-${index}`,
    name: `Item ${index}`,
  }));
  const columns = [
    { id: 'name', name: 'Name', isRowHeader: true },
    ...Array.from({ length: 29 }, (_, index) => ({
      id: `col-${index + 1}`,
      name: `Column ${index + 1}`,
    })),
  ];
  const headerWidths = new Map<string, number>();
  const cellText = (column: number, row = 0) => `col-${column} of Item ${row}`;
  const rowOf = (row: number) => {
    const element = screen
      .getByText(`Item ${row}`)
      .closest<HTMLElement>('[role=row]');
    if (!element) throw new Error(`Row ${row} was not rendered`);
    return element;
  };
  const renderedColumns = (row = 0) =>
    Array.from(
      rowOf(row).querySelectorAll('[role=gridcell]'),
      (cell) => cell.textContent,
    ).filter(Boolean);
  const gapWidths = (row = 0) =>
    Array.from(
      rowOf(row).querySelectorAll<HTMLElement>('[data-panel-table-gap]'),
      (gap) => gap.style.width,
    );
  const bodyScroller = () => {
    const element = document.querySelector<HTMLElement>(
      '[data-panel-table-body-scroll]',
    );
    if (!element) throw new Error('Body was not rendered');
    return element;
  };
  const scrollBodyTo = (left: number) => {
    const scroller = bodyScroller();
    Object.defineProperty(scroller, 'scrollLeft', {
      configurable: true,
      writable: true,
      value: left,
    });
    act(() => {
      fireEvent.scroll(scroller);
    });
  };
  const renderTable = (
    props: Partial<PanelTableProps<(typeof items)[number]>> = {},
  ) =>
    render(
      <PanelTable
        aria-label="Items"
        columns={columns}
        items={items}
        estimatedRowHeight={44}
        renderCell={(row, col) => (
          <Cell>
            {col.id === 'name' ? row.name : `${col.id} of ${row.name}`}
          </Cell>
        )}
        {...props}
      />,
    );

  beforeEach(() => {
    headerWidths.clear();
    globalThis.ResizeObserver = ResizeObserverMock;
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(
      function (this: HTMLElement) {
        return this.hasAttribute('data-index') ? 44 : 0;
      },
    );
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(
      function (this: HTMLElement) {
        return this.hasAttribute('data-panel-table-body-scroll') ? 1000 : 0;
      },
    );
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
      function (this: Element) {
        const key = this.matches('th') ? this.getAttribute('data-key') : null;
        const width = key ? (headerWidths.get(key) ?? 100) : 0;
        return { left: 0, top: 0, width, height: 0 } as DOMRect;
      },
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('anchors numeric scroll placeholders to the measured right edge', () => {
    headerWidths.set(columnKey('amount'), 150);
    renderTable({
      columns: [
        { id: 'name', name: 'Name', isRowHeader: true },
        { id: 'amount', name: 'Amount', numeric: true },
      ],
      selectionMode: 'multiple',
    });

    const skeleton = bodyScroller().querySelector<HTMLElement>(
      '[data-panel-table-skeleton]',
    );
    const svg = decodeURIComponent(
      skeleton?.style.getPropertyValue('--panel-table-skeleton') ?? '',
    );
    const firstColumn = 8 + 36;
    const rightEdge = firstColumn + 100 + 150;
    expect(svg).toContain(`<rect x='${firstColumn + 8}'`);
    expect(svg).toContain(`<rect x='${rightEdge - 8 - 67}'`);
  });

  it('searches offscreen headers without rendering every cell', () => {
    const many = Array.from({ length: 2000 }, (_, i) => ({
      id: 'key-' + i,
      name: i === 1999 ? 'Bob' : 'Alex ' + i,
    }));
    const renderCell = vi.fn((row: (typeof items)[number]) => (
      <Cell>
        <span>{row.name}</span>
      </Cell>
    ));
    renderTable({
      columns: [{ id: 'name', name: 'Name', isRowHeader: true }],
      items: many,
      renderCell,
      getRowHeaderText: (row) => row.name,
    });
    const first = screen
      .getByText('Alex 0')
      .closest<HTMLElement>('[role=row]')!;
    expect(screen.queryByText('Bob')).toBeNull();
    act(() => first.focus());
    fireEvent.keyDown(first, { key: 'b' });
    expect(document.activeElement).toBe(
      screen.getByText('Bob').closest('[role=row]'),
    );
    expect(renderCell.mock.calls.some(([row]) => row === many[1000])).toBe(
      false,
    );
  });

  it('only calls the cell renderer for the mounted rows and columns', () => {
    const many = Array.from({ length: 2000 }, (_, index) => ({
      id: 'item-' + index,
      name: 'Item ' + index,
    }));
    const renderCell = vi.fn(
      (row: (typeof items)[number], col: PanelTableColumn) => (
        <Cell>{col.id === 'name' ? row.name : col.id}</Cell>
      ),
    );
    renderTable({ items: many, renderCell });
    expect(renderCell.mock.calls.length).toBeLessThan(1000);
    expect(renderCell.mock.calls.some(([row]) => row === many.at(-1))).toBe(
      false,
    );
    expect(renderCell.mock.calls.some(([, col]) => col.id === 'col-29')).toBe(
      false,
    );

    renderCell.mockClear();
    const query = vi.spyOn(bodyScroller(), 'querySelectorAll');
    scrollBodyTo(2000);
    expect(query).not.toHaveBeenCalledWith('[role=columnheader]');
    expect(renderCell.mock.calls.some(([, col]) => col.id === 'name')).toBe(
      false,
    );
    expect(renderCell.mock.calls.some(([, col]) => col.id === 'col-29')).toBe(
      true,
    );
    expect(renderCell.mock.calls.length).toBeLessThan(1000);
  });

  it('renders the columns near the viewport and the row header of each row', () => {
    renderTable();

    expect(renderedColumns()).toContain(cellText(14));
    expect(renderedColumns()).not.toContain(cellText(15));
    expect(gapWidths()).toEqual([]);

    scrollBodyTo(2000);

    expect(screen.getByRole('rowheader', { name: 'Item 0' })).not.toBeNull();
    expect(renderedColumns()).not.toContain(cellText(16));
    expect(renderedColumns()).toContain(cellText(17));
    expect(renderedColumns()).toContain(cellText(29));
    expect(gapWidths()).toEqual(['8px', '1600px']);
    expect(rowOf(29).closest('[data-static-row]')).not.toBeNull();
    expect(renderedColumns(29)).not.toContain(cellText(16, 29));
    expect(renderedColumns(29)).toContain(cellText(17, 29));
    expect(gapWidths(29)).toEqual(['8px', '1600px']);
  });

  it('keeps the selection column rendered', () => {
    renderTable({ selectionMode: 'multiple' });
    scrollBodyTo(2000);

    expect(
      within(rowOf(0)).getByRole('checkbox', { name: /select/i }),
    ).not.toBeNull();
    expect(
      within(rowOf(29)).getByRole('checkbox', { name: /select/i }),
    ).not.toBeNull();
  });

  it('moves focus with ArrowRight into the first column after the rendered ones', () => {
    renderTable();
    const cell = screen
      .getByText(cellText(14))
      .closest<HTMLElement>('[role=gridcell]');
    act(() => cell?.focus());

    fireEvent.keyDown(document.activeElement as Element, { key: 'ArrowRight' });

    expect(document.activeElement?.textContent).toBe(cellText(15));
    expect(renderedColumns()).not.toContain(cellText(16));
    expect(gapWidths()).toEqual([]);
  });

  it('moves focus with End to the last cell of the row', () => {
    renderTable();
    act(() => screen.getByRole('rowheader', { name: 'Item 0' }).focus());

    fireEvent.keyDown(document.activeElement as Element, { key: 'End' });

    expect(document.activeElement?.getAttribute('aria-colindex')).toBe(
      String(columns.length + 2),
    );
    expect(rowOf(0).contains(document.activeElement)).toBe(true);
    expect(gapWidths()).toEqual(['1500px']);
  });

  it('keeps a static row cell whose menu is open when it leaves the rendered columns', () => {
    renderTable({
      renderCell: (row, col) =>
        col.id === 'name' ? (
          <Cell>{row.name}</Cell>
        ) : (
          <Cell>
            <MenuTrigger>
              <Button>{`Actions for ${col.id} of ${row.name}`}</Button>
              <Popover>
                <Menu aria-label="Actions">
                  <MenuItem id="kill">Kill</MenuItem>
                </Menu>
              </Popover>
            </MenuTrigger>
          </Cell>
        ),
    });
    fireEvent.click(screen.getByText('Actions for col-2 of Item 29'));
    expect(screen.getByRole('menu')).not.toBeNull();
    expect(rowOf(29).closest('[data-static-row]')).not.toBeNull();

    scrollBodyTo(2000);

    expect(screen.getByText('Actions for col-2 of Item 29')).not.toBeNull();
    expect(screen.queryByText('Actions for col-2 of Item 28')).toBeNull();
    expect(screen.getByRole('menu')).not.toBeNull();
  });

  it('moves the gaps of live rows with the header while a column is resized', () => {
    const observerOf = stubResizeObservers();
    renderTable();
    scrollBodyTo(2000);
    const headerTable = screen.getByRole('grid', { name: 'Items columns' });
    const resizer = headerTable.querySelector(
      'input[aria-label="Resizer"]',
    )?.parentElement;
    const firstHeader = headerTable.querySelector('th');
    if (!resizer || !firstHeader) throw new Error('Header was not rendered');

    act(() => {
      fireEvent.pointerDown(resizer, { pointerId: 1, button: 0, clientX: 0 });
      fireEvent.pointerMove(document, { pointerId: 1, clientX: 40 });
    });
    headerWidths.set(
      firstHeader.nextElementSibling?.getAttribute('data-key') ?? '',
      150,
    );
    observerOf(firstHeader).notify();

    expect(gapWidths()).toEqual(['8px', '1650px']);
    expect(gapWidths(29)).toEqual(['8px', '1600px']);

    act(() => {
      fireEvent.pointerUp(document, { pointerId: 1, clientX: 40 });
    });

    expect(renderedColumns()).toContain(cellText(16));
    expect(gapWidths()).toEqual(['8px', '1550px']);
    expect(gapWidths(29)).toEqual(['8px', '1550px']);
  });

  it('renders the columns that a narrower column brings into view while it is resized', () => {
    const observerOf = stubResizeObservers();
    headerWidths.set(columnKey('col-2'), 700);
    renderTable();
    const headerTable = screen.getByRole('grid', { name: 'Items columns' });
    const resizer = headerTable.querySelector(
      'input[aria-label="Resizer"]',
    )?.parentElement;
    const firstHeader = headerTable.querySelector('th');
    const rows = document.querySelector(
      '[data-panel-table-body-scroll] [data-panel-table-skeleton]',
    )?.parentElement;
    if (!resizer || !firstHeader || !rows) {
      throw new Error('Table was not rendered');
    }

    expect(renderedColumns()).toContain(cellText(8));
    expect(renderedColumns()).not.toContain(cellText(9));

    act(() => {
      fireEvent.pointerDown(resizer, { pointerId: 1, button: 0, clientX: 0 });
      fireEvent.pointerMove(document, { pointerId: 1, clientX: -600 });
    });
    headerWidths.set(columnKey('col-2'), 100);
    observerOf(firstHeader).notify();
    act(() => {
      observerOf(rows).notify();
    });

    expect(renderedColumns()).toContain(cellText(14));
    expect(renderedColumns()).not.toContain(cellText(15));
  });
});

describe('PanelTable without rows', () => {
  beforeEach(() => {
    globalThis.ResizeObserver = ResizeObserverMock;
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({
      width: 100,
    } as DOMRect);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const table = (
    props: Partial<PanelTableProps<{ id: string }, 'id' | 'size' | 'menu'>>,
  ) => (
    <PanelTable
      aria-label="Items"
      columns={[
        { id: 'id', name: 'ID', isRowHeader: true, width: 100 },
        { id: 'size', name: 'Size', numeric: true, width: 100 },
        { id: 'menu', name: 'Menu', hideLabel: true, width: 40 },
      ]}
      items={[]}
      renderCell={() => <Cell />}
      {...props}
    />
  );
  const ghostCells = (container: HTMLElement) =>
    [...container.querySelectorAll('[data-table-empty] > svg rect')].map(
      (rect) => ({
        start: Number(rect.getAttribute('x')),
        end:
          Number(rect.getAttribute('x')) + Number(rect.getAttribute('width')),
      }),
    );

  it('draws ghost rows that follow the columns above the empty state', () => {
    const { container } = render(
      table({ emptyPlaceholder: <EmptyState title="No items yet" /> }),
    );

    const [name, size, nextRow] = ghostCells(container);
    expect(screen.getByText('No items yet')).toBeTruthy();
    expect(size!.end - name!.start).toBe(183);
    expect(nextRow!.start).toBe(name!.start);
  });

  it.each([
    [
      'the empty state reports a problem',
      { emptyPlaceholder: <EmptyState title="Failed" intent="danger" /> },
    ],
    [
      'the table has an error',
      {
        error: new Error('Unavailable'),
        emptyPlaceholder: <EmptyState title="No items yet" />,
      },
    ],
  ])('draws no ghost rows when %s', (_, props) => {
    const { container } = render(table(props));
    expect(container.querySelector('[data-table-empty]')).toBeTruthy();
    expect(ghostCells(container)).toEqual([]);
  });
});

describe('PanelTable while loading', () => {
  const columns: PanelTableColumn[] = [
    { id: 'name', name: 'Name', isRowHeader: true },
  ];

  beforeAll(() => {
    globalThis.ResizeObserver = ResizeObserverMock;
  });

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  });

  afterEach(() => {
    act(() => vi.runOnlyPendingTimers());
    vi.useRealTimers();
  });

  function table(
    names: string[],
    props: Partial<PanelTableProps<{ id: string }>> = {},
  ) {
    return (
      <PanelTable
        aria-label="Items"
        columns={columns}
        items={names.map((id) => ({ id }))}
        virtualized={false}
        emptyPlaceholder={<p>Nothing here</p>}
        renderCell={(row) => <Cell>{row.id}</Cell>}
        {...props}
      />
    );
  }

  const skeletons = (container: HTMLElement) =>
    [...container.querySelectorAll('.animate-pulse')].filter(
      (element) => !element.closest('.invisible'),
    );
  const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));

  it('goes from the old rows to the new ones without skeletons when the load is fast', () => {
    const { container, rerender } = render(table(['orders']));

    rerender(table([], { isLoading: true }));
    wait(999);
    expect(screen.getByText('orders')).toBeTruthy();
    expect(skeletons(container)).toHaveLength(0);

    rerender(table(['carts']));
    expect(screen.getByText('carts')).toBeTruthy();
    expect(screen.queryByText('orders')).toBeNull();
  });

  it('does not act on loading rows', () => {
    const onRowAction = vi.fn();
    const onSelectionChange = vi.fn();
    const { container } = render(
      table([], {
        isLoading: true,
        selectionMode: 'multiple',
        selectedKeys: new Set(),
        onRowAction,
        onSelectionChange,
      }),
    );
    wait(300);

    const skeleton = skeletons(container)[0] as Element;
    fireEvent.click(skeleton);
    fireEvent.click(
      skeleton
        .closest('[role="row"]')
        ?.querySelector('input[type="checkbox"]') as Element,
    );

    expect(onRowAction).not.toHaveBeenCalled();
    expect(onSelectionChange).not.toHaveBeenCalled();
  });

  it('keeps the old footer with the old rows and hides it while the body is blank', () => {
    const { rerender, unmount } = render(
      table(['orders'], { footer: '1 instance' }),
    );
    rerender(table([], { isLoading: true, footer: 'Takes a while' }));
    expect(screen.getByText('1 instance')).toBeTruthy();
    wait(1000);
    expect(screen.queryByText('1 instance')).toBeNull();
    expect(screen.getByText('Takes a while')).toBeTruthy();
    unmount();

    render(table([], { isLoading: true, footer: 'Takes a while' }));
    expect(screen.queryByText('Takes a while')).toBeNull();
  });

  it('keeps the caption and the heading height together with the old rows', () => {
    const headingHeight = (container: HTMLElement) =>
      container
        .querySelector<HTMLElement>('[style*="--panel-table-body-heading"]')
        ?.style.getPropertyValue('--panel-table-body-heading-height');
    const { container, rerender } = render(
      table(['orders'], { caption: 'Counts differ', bodyHeadingHeight: 0 }),
    );

    rerender(table([], { isLoading: true }));
    expect(screen.getByText('Counts differ')).toBeTruthy();
    expect(headingHeight(container)).toBe('0px');
    wait(1000);
    expect(screen.queryByText('Counts differ')).toBeNull();
    expect(headingHeight(container)).toBe('36px');
  });

  it('dims the old rows, caption and footer until the new ones land', () => {
    const props = {
      caption: 'Counts differ',
      footer: '1 instance',
      toolbar: <button>Filter</button>,
    };
    const dimmed = () =>
      ['Counts differ', 'orders', '1 instance', 'Filter', 'Name'].filter(
        (name) =>
          screen
            .getAllByText(name)
            .every((element) => element.closest('[class*="opacity-60"]')),
      );
    const { rerender } = render(table(['orders'], props));
    expect(dimmed()).toEqual([]);

    rerender(table([], { ...props, isLoading: true }));
    expect(dimmed()).toEqual(['Counts differ', 'orders', '1 instance']);

    rerender(table(['orders'], props));
    expect(dimmed()).toEqual([]);
  });

  it('blocks the old rows and the footer, but not the toolbar', () => {
    const props = { footer: 'Load more', toolbar: <button>Filter</button> };
    const isBlocked = (name: string) =>
      Boolean(screen.getByText(name).closest('[inert]'));
    const { rerender } = render(table(['orders'], props));
    expect(isBlocked('orders')).toBe(false);

    rerender(table([], { ...props, isLoading: true }));
    expect(isBlocked('orders')).toBe(true);
    expect(isBlocked('Load more')).toBe(true);
    expect(isBlocked('Filter')).toBe(false);

    rerender(table(['carts'], props));
    expect(isBlocked('carts')).toBe(false);
  });

  it('sends a column change to the current list, not to the old one', () => {
    const changeOrders = vi.fn();
    const changeCarts = vi.fn();
    const columnSelection = (onChange: typeof changeOrders) => ({
      options: [...columns, { id: 'size', name: 'Size' }],
      selected: ['name'],
      onChange: (keys: Iterable<unknown>) => onChange([...keys]),
    });
    const { rerender } = render(
      table(['orders'], { columnSelection: columnSelection(changeOrders) }),
      { wrapper: MemoryRouter },
    );

    rerender(
      table([], {
        columnSelection: columnSelection(changeCarts),
        isLoading: true,
      }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Columns' }));
    wait(100);
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Size' }));
    expect(changeCarts).toHaveBeenCalledWith(['name', 'size']);
    expect(changeOrders).not.toHaveBeenCalled();
  });

  it('mounts a row again when another list has the same key', () => {
    const { rerender } = render(table(['a'], { listKey: 'orders' }));
    const row = screen.getByText('a');
    rerender(table([], { listKey: 'orders', isLoading: true }));
    rerender(table(['a'], { listKey: 'orders' }));
    expect(screen.getByText('a')).toBe(row);

    rerender(table([], { listKey: 'carts', isLoading: true }));
    expect(screen.getByText('a')).toBe(row);
    rerender(table(['a'], { listKey: 'carts' }));
    expect(screen.getByText('a')).not.toBe(row);
  });

  it('changes the rows in place when the other list needs no load, so Back can restore the scroll position', () => {
    const { rerender } = render(table(['a'], { listKey: 'orders' }));
    const row = screen.getByText('a');
    rerender(table(['a'], { listKey: 'carts' }));
    expect(screen.getByText('a')).toBe(row);

    rerender(table(['a'], { listKey: 'carts', isLoading: true }));
    rerender(table(['a'], { listKey: 'carts' }));
    expect(screen.getByText('a')).toBe(row);
  });

  it('keeps the empty state between two empty lists', () => {
    const { rerender } = render(table([]));
    const empty = screen.getByText('Nothing here');

    rerender(table([], { isLoading: true }));
    expect(screen.getByText('Nothing here')).toBe(empty);
    rerender(table([]));
    expect(screen.getByText('Nothing here')).toBe(empty);
  });

  it('shows skeletons once the load takes 1 second and starts over on the next load', () => {
    const { container, rerender } = render(table(['orders']));

    rerender(table([], { isLoading: true }));
    wait(1000);
    expect(screen.queryByText('orders')).toBeNull();
    expect(skeletons(container).length).toBeGreaterThan(0);

    rerender(table(['carts']));
    rerender(table([], { isLoading: true }));
    expect(screen.getByText('carts')).toBeTruthy();
    expect(skeletons(container)).toHaveLength(0);
  });

  it('leaves the body blank for 300 ms when there is nothing to keep', () => {
    const { container } = render(table([], { isLoading: true }));

    expect(screen.queryByText('Nothing here')).toBeNull();
    expect(skeletons(container)).toHaveLength(0);
    wait(300);
    expect(skeletons(container).length).toBeGreaterThan(0);
  });

  describe('when the list is scrolled', () => {
    beforeEach(() => {
      vi.spyOn(window, 'scrollBy').mockImplementation(() => undefined);
      vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
        function (this: Element) {
          return this.hasAttribute('data-panel-table-body-scroll')
            ? new DOMRect(0, -900, 800, 2000)
            : new DOMRect(0, 64, 800, 36);
        },
      );
    });

    afterEach(() => {
      vi.restoreAllMocks();
    });

    it('starts a new list at its first row once its rows replace the old ones', () => {
      const { rerender } = render(table(['orders'], { listKey: 'orders' }));

      rerender(table([], { listKey: 'carts', isLoading: true }));
      expect(window.scrollBy).not.toHaveBeenCalled();
      rerender(table(['carts'], { listKey: 'carts' }));
      expect(window.scrollBy).toHaveBeenCalledTimes(1);
      expect(window.scrollBy).toHaveBeenCalledWith({
        top: -964,
        behavior: 'instant',
      });

      rerender(table(['orders'], { listKey: 'orders' }));
      expect(window.scrollBy).toHaveBeenCalledTimes(2);
    });

    it('starts a new list at its first row when its columns change too', () => {
      const all = { listKey: 'all', columnWidthsStorageKey: 'all' };
      const one = { listKey: 'one', columnWidthsStorageKey: 'one' };
      const { rerender } = render(table(['orders'], all));

      rerender(table(['carts'], one));
      expect(window.scrollBy).toHaveBeenCalledTimes(1);

      rerender(table([], { ...all, isLoading: true }));
      expect(window.scrollBy).toHaveBeenCalledTimes(1);
      rerender(table(['orders'], all));
      expect(window.scrollBy).toHaveBeenCalledTimes(2);
    });

    it('keeps the place when the same list refreshes', () => {
      const { rerender } = render(table(['orders'], { listKey: 'orders' }));

      rerender(table([], { listKey: 'orders', isLoading: true }));
      rerender(table(['orders'], { listKey: 'orders' }));
      rerender(table(['orders'], { listKey: 'orders', isLoading: true }));
      wait(1000);
      rerender(table(['orders'], { listKey: 'orders' }));
      expect(window.scrollBy).not.toHaveBeenCalled();
    });
  });

  it('runs the old row action and ignores selection on rows it keeps', () => {
    const openOrders = vi.fn();
    const openCarts = vi.fn();
    const onSelectionChange = vi.fn();
    const selection = {
      selectionMode: 'multiple' as const,
      selectedKeys: new Set<string>(),
      onSelectionChange,
    };
    const { rerender } = render(
      table(['orders'], { ...selection, onRowAction: openOrders }),
    );

    rerender(
      table([], { ...selection, onRowAction: openCarts, isLoading: true }),
    );
    fireEvent.click(screen.getByText('orders'));
    expect(openOrders).toHaveBeenCalledWith('orders');
    expect(openCarts).not.toHaveBeenCalled();

    for (const checkbox of screen.getAllByRole('checkbox')) {
      fireEvent.click(checkbox);
    }
    expect(onSelectionChange).not.toHaveBeenCalled();
  });
});
