import { act, renderHook } from '@testing-library/react';
import { useTableState } from 'react-stately';
import { vi } from 'vitest';
import { LEFT_SPACER_ID, RIGHT_SPACER_ID } from '../columnSync';
import {
  columnKey,
  DRAG_COLUMN_KEY,
  internalCellKey,
  SELECTION_COLUMN_KEY,
} from '../keys';
import { createFlatCollection } from './flatCollection';

const columns = [
  { key: columnKey(LEFT_SPACER_ID) },
  { key: SELECTION_COLUMN_KEY },
  { key: columnKey('name'), isRowHeader: true, textValue: 'Name' },
  { key: columnKey('details') },
  { key: columnKey(RIGHT_SPACER_ID) },
];

describe('createFlatCollection', () => {
  it('reaches either end of a large table without evaluating cell content', () => {
    const items = Array.from({ length: 200_000 }, (_, i) => ({
      id: String(i),
    }));
    const text = vi.fn(
      ({ id }: { id: string }, index: number) => `${id}/${index}`,
    );
    const table = createFlatCollection(items, columns, text);
    expect(table.size).toBe(items.length);
    expect(table.columnCount).toBe(columns.length);
    expect(table.headerRows).toHaveLength(1);
    expect(table.getFirstKey()).toBe('0');
    expect(table.getLastKey()).toBe('199999');
    expect(table.getKeyBefore('0')).toBeNull();
    expect(table.getKeyAfter('199999')).toBeNull();
    expect(table.getKeyAfter('100000')).toBe('100001');
    expect(table.getKeyBefore('100000')).toBe('99999');
    expect(table.indexByKey.get('100000')).toBe(100_000);
    const row = table.rows[100_000]!;
    expect(row.value).toBe(items[100_000]);
    expect(table.getItem('100000')).toBe(row);
    const cell = table.getCell(row, 2);
    expect(table.getItem(cell.key)?.parentKey).toBe(row.key);
    expect(table.getItem(cell.key)?.column).toBe(table.columns[2]);
    expect(text).not.toHaveBeenCalled();
    expect(cell.textValue).toBe('100000/2');
    expect(table.getItem(cell.key)?.textValue).toBe('100000/2');
    expect(table.getTextValue(row.key)).toBe('100000/2');
    expect(text).toHaveBeenCalledTimes(1);
  });

  it('keeps internal cells distinct from data keys across reordering', () => {
    const seed = createFlatCollection([{ id: 'a' }], columns, () => '');
    const collision = String(seed.getCell(seed.rows[0]!, 2).key);
    const items = [
      { id: 'a:b:c' },
      { id: 'a' },
      { id: 'name' },
      { id: 'headerrow-0' },
      { id: collision },
    ];
    const definitions = [
      ...columns,
      { key: DRAG_COLUMN_KEY },
      { key: columnKey('selection') },
      { key: columnKey('b:c:name') },
      { key: columnKey('x:y/é') },
    ];
    const before = createFlatCollection(items, definitions, () => '');
    const after = createFlatCollection(
      items.toReversed(),
      definitions.toReversed(),
      () => '',
    );
    for (const row of before.rows) {
      const cells = [...before.getChildren(row.key)];
      expect(cells[0]?.key).toBe(internalCellKey(row.key, 'leading'));
      expect(cells[1]?.key).toBe(internalCellKey(row.key, 'selection'));
      expect(cells[5]?.key).toBe(internalCellKey(row.key, 'drag'));
      expect(cells[2]?.key).not.toContain('\u0000');
      expect(cells[0]?.key).toBe(row.firstChildKey);
      expect(cells.at(-1)?.key).toBe(row.lastChildKey);
      for (const cell of cells) {
        const moved = after.getItem(cell.key);
        expect(moved?.parentKey).toBe(row.key);
        expect(moved?.column?.key).toBe(cell.column?.key);
        expect(moved?.index).toBe(definitions.length - 1 - cell.index);
        expect(before.getKeyBefore(cell.key)).toBe(
          cells[cell.index - 1]?.key ?? null,
        );
        expect(before.getKeyAfter(cell.key)).toBe(
          cells[cell.index + 1]?.key ?? null,
        );
      }
    }
    expect(after.getItem(collision)?.type).toBe('item');
    expect(after.getItem('cell:a:selection')).toBeNull();
    expect(after.getItem('unknown')).toBeNull();
  });

  it('uses only row headers to announce selected rows', () => {
    const text = vi.fn((_row, index) => String(index));
    const table = createFlatCollection(
      [{ id: 'one' }],
      [...columns, { key: columnKey('second'), isRowHeader: true }],
      text,
    );
    const header = table.headerRows[0]!;
    expect([...table.getChildren(header.key)]).toEqual(table.columns);
    expect(table.getKeyAfter(columnKey('name'))).toBe(columnKey('details'));
    expect(table.getKeyBefore(columnKey('details'))).toBe(columnKey('name'));
    expect(table.getTextValue('one')).toBe('2 5');
    expect(text).toHaveBeenCalledTimes(2);
    expect(table.getTextValue(columnKey('name'))).toBe('Name');
    expect(table.getTextValue('removed')).toBe('');
  });

  it('extends React Aria selection through offscreen rows and skips disabled rows', () => {
    const items = Array.from({ length: 102 }, (_, i) => ({ id: String(i) }));
    const collection = createFlatCollection(items, columns, () => '');
    const { result } = renderHook(() =>
      useTableState({
        collection,
        selectionMode: 'multiple',
        disabledKeys: ['55'],
      }),
    );
    act(() => result.current.selectionManager.toggleSelection('100'));
    const first = collection.getCell(collection.rows[1]!, 2);
    act(() => result.current.selectionManager.extendSelection(first.key));
    const selected = result.current.selectionManager.selectedKeys;
    expect(selected.size).toBe(99);
    expect(selected.has('55')).toBe(false);
    expect(selected.has('1')).toBe(true);
    expect(selected.has('100')).toBe(true);
  });

  it('returns no row for an empty table or stale cell key', () => {
    const empty = createFlatCollection([], columns, () => '');
    const one = createFlatCollection([{ id: 'one' }], columns, () => '');
    const cell = one.getCell(one.rows[0]!, 2);
    expect(empty.getItem(cell.key)).toBeNull();
    expect(empty.at(0)).toBeNull();
    expect(empty.getFirstKey()).toBeNull();
    expect(empty.getLastKey()).toBeNull();
    expect([...empty.getChildren(empty.body.key)]).toEqual([]);
  });
});
