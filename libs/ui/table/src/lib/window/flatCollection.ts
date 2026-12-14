import type { ITableCollection, Key } from 'react-stately';
import { LEFT_SPACER_ID } from '../columnSync';
import {
  columnKey,
  DRAG_COLUMN_KEY,
  internalCellKey,
  SELECTION_COLUMN_KEY,
  tableBodyKeyProps,
  tableHeaderKeyProps,
} from '../keys';

export type GridNode = ITableCollection<object>['rows'][number];

export interface FlatCollection extends ITableCollection<object> {
  indexByKey: Map<Key, number>;
  getCell(row: GridNode, index: number): GridNode;
  getChildren(key: Key): Iterable<GridNode>;
  getTextValue(key: Key): string;
  setHeaderText(row: number, column: number, value: string): void;
}

interface FlatColumn {
  key: Key;
  isRowHeader?: boolean;
  textValue?: string;
}

const HEADER_KEY = (tableHeaderKeyProps as { id: string }).id;
const BODY_KEY = (tableBodyKeyProps as { id: string }).id;
const HEADER_ROW_KEY = '\u0000internal:header-row';
const EMPTY_PROPS = {};
const EMPTY_NODES: GridNode[] = [];

function cellSlot({ key }: FlatColumn) {
  if (key === SELECTION_COLUMN_KEY) return 'selection';
  if (key === DRAG_COLUMN_KEY) return 'drag';
  if (key === columnKey(LEFT_SPACER_ID)) return 'leading';
  return encodeURIComponent(JSON.stringify(key));
}

export function createFlatCollection<T extends { id: string }>(
  items: T[],
  definitions: FlatColumn[],
  getCellText: (item: T, index: number) => string,
): FlatCollection {
  const columns = definitions.map<GridNode>((column, index) => ({
    type: 'column',
    key: column.key,
    parentKey: HEADER_KEY,
    prevKey: definitions[index - 1]?.key ?? null,
    nextKey: definitions[index + 1]?.key ?? null,
    index,
    colIndex: index,
    level: 0,
    hasChildNodes: false,
    childNodes: EMPTY_NODES,
    textValue: column.textValue ?? '',
    value: null,
    rendered: null,
    props: column,
  }));
  const headers = columns.filter((column) => column.props.isRowHeader);
  const headerText = definitions.map((column) =>
    column.isRowHeader ? new Array<string>() : null,
  );
  function readText(row: number, column: number) {
    const cache = headerText[column];
    if (!cache) return getCellText(items[row]!, column);
    return (cache[row] ??= getCellText(items[row]!, column));
  }
  const slots = definitions.map(cellSlot);
  const columnBySlot = new Map(slots.map((slot, index) => [slot, index]));
  const indexByKey = new Map<Key, number>();

  function cellKey(id: Key, index: number) {
    const slot = slots[index];
    if (slot == null) return null;
    if (slot === 'selection' || slot === 'drag' || slot === 'leading') {
      return internalCellKey(id, slot)!;
    }
    let key = `cell:${id}:${slot}`;
    while (indexByKey.has(key)) key = '_' + key;
    return key;
  }

  class Cell implements GridNode {
    type = 'cell';
    level = 1;
    hasChildNodes = false;
    childNodes = EMPTY_NODES;
    rendered = null;
    value = null;
    props = EMPTY_PROPS;

    constructor(
      readonly row: GridNode,
      readonly index: number,
    ) {}

    get key() {
      return cellKey(this.row.key, this.index)!;
    }
    get parentKey() {
      return this.row.key;
    }
    get colIndex() {
      return this.index;
    }
    get column() {
      return columns[this.index]!;
    }
    get prevKey() {
      return cellKey(this.row.key, this.index - 1);
    }
    get nextKey() {
      return cellKey(this.row.key, this.index + 1);
    }
    get textValue() {
      return readText(this.row.index, this.index);
    }
  }

  function* cells(row: GridNode) {
    for (let i = 0; i < columns.length; i++) yield new Cell(row, i);
  }

  class Row implements GridNode {
    constructor(
      readonly value: T,
      readonly index: number,
    ) {}

    get type() {
      return 'item';
    }
    get level() {
      return 0;
    }
    get hasChildNodes() {
      return columns.length > 0;
    }
    get parentKey() {
      return BODY_KEY;
    }
    get textValue() {
      return '';
    }
    get rendered() {
      return null;
    }
    get props() {
      return EMPTY_PROPS;
    }

    get key() {
      return this.value.id;
    }
    get prevKey() {
      return items[this.index - 1]?.id ?? null;
    }
    get nextKey() {
      return items[this.index + 1]?.id ?? null;
    }
    get firstChildKey() {
      return cellKey(this.key, 0);
    }
    get lastChildKey() {
      return cellKey(this.key, columns.length - 1);
    }
    get childNodes(): Iterable<GridNode> {
      return cells(this);
    }
  }

  const rows = items.map((item, index) => {
    indexByKey.set(item.id, index);
    return new Row(item, index);
  });

  function group(type: string, key: Key, children: GridNode[]): GridNode {
    return {
      type,
      key,
      index: 0,
      level: 0,
      textValue: '',
      value: null,
      rendered: null,
      hasChildNodes: children.length > 0,
      firstChildKey: children[0]?.key ?? null,
      lastChildKey: children.at(-1)?.key ?? null,
      childNodes: children,
      props: EMPTY_PROPS,
    };
  }
  const head = group('tableheader', HEADER_KEY, columns);
  const headerRow = group('headerrow', HEADER_ROW_KEY, columns);
  const body = group('tablebody', BODY_KEY, rows);
  const structural = new Map(
    [head, headerRow, body, ...columns].map((node) => [node.key, node]),
  );

  function getItem(key: Key): GridNode | null {
    const index = indexByKey.get(key);
    if (index !== undefined) return rows[index]!;
    const node = structural.get(key);
    if (node) return node;
    if (typeof key !== 'string') return null;
    const separator = key.lastIndexOf(':');
    const column = columnBySlot.get(key.slice(separator + 1));
    if (column === undefined) return null;
    const row = indexByKey.get(key.slice(key.indexOf(':') + 1, separator));
    if (row === undefined) return null;
    const cell = new Cell(rows[row]!, column);
    return cell.key === key ? cell : null;
  }

  return {
    columns,
    columnCount: columns.length,
    rowHeaderColumnKeys: new Set(headers.map((column) => column.key)),
    headerRows: [headerRow],
    head,
    body,
    rows,
    size: rows.length,
    indexByKey,
    getItem,
    getCell: (row, index) => new Cell(row, index),
    getKeys: () => indexByKey.keys(),
    [Symbol.iterator]: () => rows.values(),
    getFirstKey: () => body.firstChildKey ?? null,
    getLastKey: () => body.lastChildKey ?? null,
    getKeyAfter: (key) => getItem(key)?.nextKey ?? null,
    getKeyBefore: (key) => getItem(key)?.prevKey ?? null,
    at: (index) => rows[index] ?? null,
    getChildren: (key) => getItem(key)?.childNodes ?? EMPTY_NODES,
    setHeaderText(row, column, value) {
      const cache = headerText[column];
      if (cache) cache[row] = value;
    },
    getTextValue(key) {
      const index = indexByKey.get(key);
      if (index === undefined) return getItem(key)?.textValue ?? '';
      return headers
        .map((column) => readText(index, column.index))
        .filter(Boolean)
        .join(' ');
    },
  };
}
