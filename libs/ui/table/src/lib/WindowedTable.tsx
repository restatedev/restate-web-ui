import { useRowSlots } from './window/useRowSlots';
import {
  createContext,
  Fragment,
  memo,
  startTransition,
  useCallback,
  useContext,
  useDeferredValue,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type ContextType,
  type CSSProperties,
  type PropsWithChildren,
  type ReactNode,
} from 'react';
import {
  ButtonContext,
  CollectionRendererContext,
  DEFAULT_SLOT,
  DefaultCollectionRenderer,
  Rect,
  setInteractionModality,
  Size,
  TableStateContext,
  type CollectionRenderer,
  type Key,
} from 'react-aria-components';
import { flushSync } from 'react-dom';
import type { Range } from '@tanstack/react-virtual';
import {
  useGrowRenderWindowWhenIdle,
  useQuietWindowVirtualizer,
  useRenderWindow,
  useWindowScrollMargin,
  type RenderWindowOptions,
} from '@restate/util-render-window';
import {
  ColumnGap,
  StaticSelectionCheckbox,
  FOCUSABLE,
  copyRowCollection,
  stopChildInteraction,
  type LightCells,
  type ColumnWindow,
} from './window/cells';
import { FlatRow, getFlatLayout, type FlatBody } from './window/FlatRow';
import { afterFastScroll, isScrollingFast } from './scrollSpeed';
import { DRAG_COLUMN_KEY, internalCellKey, SELECTION_COLUMN_KEY } from './keys';
import { WindowedCellsContext } from './window/WindowedCellsContext';

const IDLE_CELLS_PER_SIDE = 216;
const IDLE_CELLS_PER_STEP = 80;
const FAST_SCROLL_LEAD_ROWS = 6;
const FAST_SCROLL_NEW_CELLS_PER_FRAME = 240;
const MAX_IDLE_ROWS = 48;
const MAX_IDLE_STEP = 20;
const SKIP_FAR_ROW_PAINT =
  typeof CSS !== 'undefined' && !CSS.supports('-moz-appearance', 'none');
const LIVE_MARGIN = 4;
const KEEP_LIVE_MARGIN = LIVE_MARGIN * 4;
const SETTLE_BATCH = 8;
const SETTLE_DELAY_MS = 30;
const LONG_PRESS_MS = 500;
const REPLAYED_SLOTS = '[slot=selection], [slot=chevron]';
const CELL_IN_USE = '[aria-expanded=true]:not([role=row])';
const STATIC_ROW_IN_USE = `[data-static-row] ${CELL_IN_USE}`;
const BODY_SCROLL = '[data-panel-table-body-scroll]';
const COLUMN_STEPS_PER_VIEWPORT = 4;
const MIN_COLUMN_STEP = 160;
const LIGHT_CELL = '[data-light-cell]';
const RESTORE_FOCUS_EVENT = 'react-aria-focus-scope-restore';
const ARROW_STEPS: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1 };
const NATIVE_CONTROLS =
  'a[href], button, input, select, textarea, label, summary, [tabindex]:not([tabindex="-1"]), [contenteditable]:not([contenteditable="false"]), [role=button], [role=link]';

type RootProps = ComponentProps<CollectionRenderer['CollectionRoot']>;
type BranchProps = ComponentProps<CollectionRenderer['CollectionBranch']>;
type CollectionNode = BranchProps['parent'];
type TableCollection = BranchProps['collection'] & {
  columns?: CollectionNode[];
  headerRows?: unknown[];
  rowHeaderColumnKeys?: ReadonlySet<Key>;
  expandedKeys?: ReadonlySet<Key>;
};
type TableCellNode = CollectionNode & {
  colIndex?: number | null;
  colSpan?: number | null;
};
type TableStateValue = NonNullable<ContextType<typeof TableStateContext>>;

interface WindowedTableOptions {
  columnWidths: ReadonlyMap<Key, number>;
  totalWidth: number;
  estimatedRowHeight: number;
  headingHeight: number;
  skeletonStyle?: CSSProperties;
}

export const WindowedTableContext = createContext<WindowedTableOptions>({
  columnWidths: new Map(),
  totalWidth: 0,
  estimatedRowHeight: 43,
  headingHeight: 0,
});

const PersistedKeysContext = createContext<RootProps['persistedKeys']>(null);

function getFocusables(cell: Element) {
  return Array.from(cell.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    (element) =>
      element.checkVisibility?.({ visibilityProperty: true }) ?? true,
  );
}

function focusControl(element: HTMLElement) {
  element.focus({ preventScroll: true });
  element.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
}

const LightCellsContext = createContext<LightCells>({
  focus: () => undefined,
  isHeld: () => false,
  getActiveCell: () => null,
});

const ALL_COLUMNS: ColumnWindow = {
  first: 0,
  last: Infinity,
  cellsInUse: new Map(),
};

const ColumnWindowContext = createContext<ColumnWindow>(ALL_COLUMNS);

function columnOffsets(widths: readonly number[]) {
  const offsets = [0];
  let total = 0;
  for (const width of widths) offsets.push((total += width));
  return offsets;
}

function firstOffset(
  offsets: readonly number[],
  position: number,
  inclusive: boolean,
) {
  let lo = 0;
  let hi = offsets.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    const value = offsets[mid]!;
    if (value < position || (!inclusive && value === position)) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function getColumnRange(
  offsets: readonly number[],
  scrollLeft: number,
  viewportWidth: number,
) {
  const step = Math.max(
    MIN_COLUMN_STEP,
    Math.round(viewportWidth / COLUMN_STEPS_PER_VIEWPORT),
  );
  const bucket = Math.floor(scrollLeft / step);
  const from = (bucket - 1) * step;
  const to = (bucket + 2) * step + viewportWidth;
  return {
    first: Math.max(0, firstOffset(offsets, from, false) - 1),
    last: Math.min(offsets.length - 2, firstOffset(offsets, to, true) - 1),
  };
}

function isInColumnWindow(
  columnWindow: ColumnWindow,
  start: number,
  span: number,
) {
  return start <= columnWindow.last && start + span - 1 >= columnWindow.first;
}

function isInternalColumn(key: Key | undefined) {
  return key === SELECTION_COLUMN_KEY || key === DRAG_COLUMN_KEY;
}

function renderWindowedCells(
  nodes: Iterable<CollectionNode>,
  isRendered: (cell: TableCellNode, start: number) => boolean,
  widthAt: (index: number) => number,
  renderCell: (cell: TableCellNode) => ReactNode,
) {
  const rendered: ReactNode[] = [];
  let next = 0;
  for (const node of nodes) {
    const cell = node as TableCellNode;
    const start = cell.colIndex ?? cell.index;
    if (cell.type === 'cell') {
      if (!isRendered(cell, start)) continue;
      if (start > next) {
        let width = 0;
        for (let index = next; index < start; index++) width += widthAt(index);
        rendered.push(
          <ColumnGap
            key={`\u0000gap:${next}`}
            first={next}
            last={start - 1}
            width={width}
          />,
        );
      }
      next = start + (cell.colSpan ?? 1);
    }
    rendered.push(renderCell(cell));
  }
  return rendered;
}

type LayoutDelegate = NonNullable<CollectionRenderer['layoutDelegate']>;

interface LayoutState {
  virtualizer: {
    measurementsCache: { start: number; size: number }[];
    getTotalSize(): number;
  };
  scrollMargin: number;
  indexByKey: ReadonlyMap<Key, number>;
  collection: BranchProps['collection'];
  totalWidth: number;
}

type LayoutStateRef = { current: LayoutState | null };

const LayoutStateContext = createContext<LayoutStateRef>({ current: null });

function createLayoutDelegate(stateRef: LayoutStateRef): LayoutDelegate {
  const rowIndex = (state: LayoutState, key: Key) => {
    const index = state.indexByKey.get(key);
    if (index !== undefined) return index;
    const parentKey = state.collection.getItem(key)?.parentKey;
    return parentKey == null ? undefined : state.indexByKey.get(parentKey);
  };
  return {
    getItemRect(key) {
      const state = stateRef.current;
      if (!state) return null;
      const index = rowIndex(state, key);
      const item =
        index === undefined
          ? undefined
          : state.virtualizer.measurementsCache[index];
      if (!item) return null;
      return new Rect(
        0,
        item.start - state.scrollMargin,
        state.totalWidth,
        item.size,
      );
    },
    getVisibleRect() {
      const scrollMargin = stateRef.current?.scrollMargin ?? 0;
      const top = window.scrollY - scrollMargin;
      return new Rect(
        window.scrollX,
        Math.max(0, top),
        window.innerWidth,
        Math.max(0, window.innerHeight + Math.min(0, top)),
      );
    },
    getContentSize() {
      const state = stateRef.current;
      return new Size(
        state?.totalWidth ?? 0,
        state?.virtualizer.getTotalSize() ?? 0,
      );
    },
  };
}

const renderedNodes = new WeakMap<object, ReactNode>();

function renderNode(node: CollectionNode): ReactNode {
  if (renderedNodes.has(node)) return renderedNodes.get(node);
  const rendered = node.render?.(node) ?? null;
  renderedNodes.set(node, rendered);
  return rendered;
}

function getRowKey(collection: BranchProps['collection'], key: Key) {
  const node = collection.getItem(key);
  return node?.type === 'cell' ? (node.parentKey ?? null) : key;
}

function getFocusedRowKey(state: TableStateValue | null) {
  const key = state?.selectionManager.focusedKey;
  if (state == null || key == null) return null;
  return getRowKey(state.collection, key);
}

interface StaticColumns {
  headerRowCount: number;
  keys: Key[];
  rowHeaders: ReadonlySet<number>;
  treeIndex: number | null;
}

interface TreeRow {
  hasChildItems: boolean;
  isExpanded: boolean;
  posInSet: number;
  setSize: number;
}

function getTreeRow(
  collection: TableCollection,
  node: CollectionNode,
): TreeRow {
  const lastChild =
    node.lastChildKey == null ? null : collection.getItem(node.lastChildKey);
  const hasChildItems =
    Boolean(node.props?.hasChildItems) || lastChild?.type !== 'cell';
  const parent =
    node.parentKey == null ? null : collection.getItem(node.parentKey);
  const offset =
    parent?.type === 'item' ? (collection.columns?.length ?? 0) : 0;
  let lastSibling =
    parent?.lastChildKey == null
      ? null
      : collection.getItem(parent.lastChildKey);
  while (
    lastSibling &&
    lastSibling.type !== 'item' &&
    lastSibling.prevKey != null
  ) {
    lastSibling = collection.getItem(lastSibling.prevKey);
  }
  return {
    hasChildItems,
    isExpanded:
      hasChildItems && Boolean(collection.expandedKeys?.has(node.key)),
    posInSet: node.index - offset + 1,
    setSize: (lastSibling?.index ?? node.index) - offset + 1,
  };
}

function getRenderWindowOptions(cellsPerRow: number): RenderWindowOptions {
  const cells = Math.max(1, cellsPerRow);
  const idleRows = Math.min(
    MAX_IDLE_ROWS,
    Math.floor(IDLE_CELLS_PER_SIDE / cells),
  );
  return {
    overscan: Math.min(12, Math.max(6, Math.floor(400 / cells))),
    scrollAhead: 14,
    idleRowsAbove: idleRows,
    idleRowsBelow: idleRows,
    step: 2,
    maxGrowth: 5,
    idleStep: Math.min(
      MAX_IDLE_STEP,
      Math.max(1, Math.floor(IDLE_CELLS_PER_STEP / cells)),
    ),
  };
}

function getColumnsSignature(collection: TableCollection) {
  return JSON.stringify([
    collection.headerRows?.length ?? 1,
    (collection.columns ?? []).map((column) => [
      column.key,
      collection.rowHeaderColumnKeys?.has(column.key) ||
      column.props?.isRowHeader
        ? 1
        : 0,
    ]),
  ]);
}

const staticCells = new WeakMap<
  object,
  { collection: object; cells: TableCellNode[] }
>();

function getStaticCells(collection: TableCollection, row: CollectionNode) {
  const cached = staticCells.get(row);
  if (cached?.collection === collection) return cached.cells;
  const cells = Array.from(collection.getChildren?.(row.key) ?? []).filter(
    (node) => node.type === 'cell',
  );
  const isSame =
    cached?.cells.length === cells.length &&
    cells.every((cell, index) => cell === cached.cells[index]);
  const entry = { collection, cells: isSame ? cached.cells : cells };
  staticCells.set(row, entry);
  return entry.cells;
}

function getElementsInUse(container: Element, selector: string) {
  const active = document.activeElement;
  return [
    ...container.querySelectorAll(selector),
    ...(active && container.contains(active) ? [active] : []),
  ];
}

function getStaticRowsInUse(container: Element, rows: readonly { key: Key }[]) {
  const keys = new Set<Key>();
  for (const element of getElementsInUse(container, STATIC_ROW_IN_USE)) {
    const index =
      element.closest<HTMLElement>('[data-static-row]')?.dataset.index;
    const key = index ? rows[Number(index)]?.key : undefined;
    if (key != null) keys.add(key);
  }
  return keys;
}

function getCellsInUse(container: Element, rows: readonly { key: Key }[]) {
  const cells = new Map<Key, Set<number>>();
  for (const element of getElementsInUse(container, CELL_IN_USE)) {
    const index = element.closest<HTMLElement>('[data-index]')?.dataset.index;
    const key = index ? rows[Number(index)]?.key : undefined;
    const column =
      Number(
        element.closest('[aria-colindex]')?.getAttribute('aria-colindex'),
      ) - 1;
    if (key == null || !(column >= 0)) continue;
    cells.set(key, (cells.get(key) ?? new Set()).add(column));
  }
  return cells;
}

function addKeys(keys: Key[]) {
  return (current: ReadonlySet<Key>) => {
    let next: Set<Key> | null = null;
    for (const key of keys) {
      if (current.has(key)) continue;
      next ??= new Set(current);
      next.add(key);
    }
    return next ?? current;
  };
}

function deleteKeys(keys: Key[]) {
  return (current: ReadonlySet<Key>) => {
    let next: Set<Key> | null = null;
    for (const key of keys) {
      if (!current.has(key)) continue;
      next ??= new Set(current);
      next.delete(key);
    }
    return next ?? current;
  };
}

function getDataAttributes(props: Record<string, unknown> | undefined) {
  const attributes: Record<string, unknown> = {};
  for (const name in props) {
    if (name.startsWith('data-')) attributes[name] = props[name];
  }
  return attributes;
}

function resolveClassName(
  className: unknown,
  values: Record<string, unknown>,
  defaultClassName: string,
) {
  if (typeof className === 'function') {
    return className({ ...values, defaultClassName });
  }
  return typeof className === 'string' ? className : defaultClassName;
}

function rowWrapperStyle(offset: number): CSSProperties {
  return {
    position: 'absolute',
    top: 0,
    left: 0,
    width: '100%',
    transform: `translateY(${offset}px)`,
  };
}

function cellWidth(
  cell: TableCellNode,
  columnKeyAt: (index: number) => Key | undefined,
  columnWidths: ReadonlyMap<Key, number>,
) {
  const start = cell.colIndex ?? cell.index;
  const span = cell.colSpan ?? 1;
  let width = 0;
  for (let index = start; index < start + span; index++) {
    const key = columnKeyAt(index);
    if (key != null) width += columnWidths.get(key) ?? 0;
  }
  return width;
}

function WindowedCollectionRoot({ collection, persistedKeys }: RootProps) {
  const { totalWidth, headingHeight } = useContext(WindowedTableContext);
  return (
    <div
      role="presentation"
      style={{ position: 'relative', width: totalWidth || undefined }}
    >
      <PersistedKeysContext.Provider value={persistedKeys}>
        {Array.from(collection, (node) =>
          node.type === 'tablebody' ? (
            <Fragment key={node.key}>{renderNode(node)}</Fragment>
          ) : (
            <div
              key={node.key}
              role="presentation"
              style={{ height: headingHeight, overflow: 'hidden' }}
            >
              {renderNode(node)}
            </div>
          ),
        )}
      </PersistedKeysContext.Provider>
    </div>
  );
}

function RowCells({
  collection,
  parent,
}: Pick<BranchProps, 'collection' | 'parent'>) {
  const { columnWidths } = useContext(WindowedTableContext);
  const persistedKeys = useContext(PersistedKeysContext);
  const lightCells = useContext(LightCellsContext);
  const columnWindow = useContext(ColumnWindowContext);
  const state = useContext(TableStateContext);
  const tableCollection = collection as TableCollection;
  const columns = tableCollection.columns;
  const columnKeyAt = (index: number) => columns?.[index]?.key;
  const manager = state?.selectionManager;
  const level = (parent.level ?? 0) + 1;
  const tree = getTreeRow(tableCollection, parent);
  const treeColumn = state?.treeColumn;
  const activeCell = lightCells.getActiveCell();
  const activeColumn =
    activeCell?.closest('[role=row]')?.getAttribute('data-key') ===
    String(parent.key)
      ? activeCell?.getAttribute('aria-colindex')
      : null;
  const cellsInUse = columnWindow.cellsInUse.get(parent.key);
  const isRowHeader = (column: CollectionNode | undefined) =>
    Boolean(
      column &&
      (tableCollection.rowHeaderColumnKeys?.has(column.key) ||
        column.props?.isRowHeader),
    );
  const isRendered = (cell: TableCellNode, start: number) =>
    isInColumnWindow(columnWindow, start, cell.colSpan ?? 1) ||
    isRowHeader(columns?.[start]) ||
    isInternalColumn(columns?.[start]?.key) ||
    cell.key === manager?.focusedKey ||
    Boolean(persistedKeys?.has(cell.key)) ||
    Boolean(cellsInUse?.has(start)) ||
    activeColumn === String(start + 1);
  const widthAt = (index: number) =>
    columnWidths.get(columnKeyAt(index) ?? '') ?? 0;
  const renderCell = (cell: TableCellNode) => {
    const start = cell.colIndex ?? cell.index;
    const width = cellWidth(cell, columnKeyAt, columnWidths);
    const column = columns?.[start];
    const isPromoted =
      cell.key === manager?.focusedKey || Boolean(persistedKeys?.has(cell.key));
    const isLive =
      cell.type !== 'cell' ||
      isRowHeader(column) ||
      (activeColumn === String(start + 1)
        ? !activeCell?.hasAttribute('data-light-cell')
        : isPromoted && !lightCells.isHeld(cell.key));
    if (isLive) {
      return (
        <div
          key={cell.key}
          role="presentation"
          data-panel-table-cell=""
          style={{ flex: 'none', width }}
        >
          {renderNode(cell)}
        </div>
      );
    }
    const isTreeColumn = treeColumn != null && column?.key === treeColumn;
    const needsValues =
      typeof cell.props?.className === 'function' ||
      typeof cell.props?.children === 'function';
    const isSelected = manager?.isSelected(parent.key) ?? false;
    return (
      <CollectionRendererContext.Provider
        key={cell.key}
        value={DefaultCollectionRenderer}
      >
        <StaticCell
          cell={cell}
          width={width}
          id=""
          isRowHeader={false}
          level={level}
          isExpanded={tree.isExpanded}
          hasChildItems={tree.hasChildItems}
          isTreeColumn={isTreeColumn}
          onFocusCell={lightCells.focus}
          isTabStop={cell.key === manager?.focusedKey}
          values={
            needsValues
              ? {
                  isSelected,
                  isDisabled: manager?.isDisabled(parent.key) ?? false,
                  isFocused: false,
                  isFocusVisible: false,
                  isFocusVisibleWithinRow: false,
                  isHovered: false,
                  isPressed: false,
                  id: cell.key,
                  level,
                  hasChildItems: tree.hasChildItems,
                  isExpanded: tree.isExpanded,
                  columnIndex: start,
                  isTreeColumn,
                }
              : undefined
          }
        />
      </CollectionRendererContext.Provider>
    );
  };
  return renderWindowedCells(
    collection.getChildren?.(parent.key) ?? [],
    isRendered,
    widthAt,
    renderCell,
  );
}

const WindowedRow = memo(function WindowedRow({
  node,
  index,
  offset,
  isBeforeSelected,
  measureElement,
}: {
  node: CollectionNode;
  index: number;
  offset: number;
  isBeforeSelected: boolean;
  measureElement: (element: Element | null) => void;
}) {
  return (
    <div
      role="presentation"
      data-index={index}
      data-before-selected={isBeforeSelected || undefined}
      ref={measureElement}
      style={rowWrapperStyle(offset)}
    >
      {renderNode(node)}
    </div>
  );
});

const StaticCell = memo(function StaticCell({
  cell,
  width,
  id,
  isRowHeader,
  level,
  isExpanded,
  hasChildItems,
  isTreeColumn,
  values,
  onFocusCell,
  isTabStop,
  children,
}: PropsWithChildren<{
  cell: TableCellNode;
  width: number;
  id: string;
  isRowHeader: boolean;
  level: number;
  isExpanded: boolean;
  hasChildItems: boolean;
  isTreeColumn: boolean;
  values: Record<string, unknown> | undefined;
  onFocusCell?: LightCells['focus'];
  isTabStop?: boolean;
}>) {
  const start = cell.colIndex ?? cell.index;
  const content = cell.props?.children;
  return (
    <div
      role="presentation"
      data-panel-table-cell=""
      style={{ flex: 'none', width }}
    >
      <div
        id={isRowHeader ? id : undefined}
        role={isRowHeader ? 'rowheader' : 'gridcell'}
        ref={onFocusCell ? copyRowCollection : undefined}
        data-light-cell={onFocusCell ? '' : undefined}
        data-key={onFocusCell ? cell.key : undefined}
        tabIndex={onFocusCell ? (isTabStop ? 0 : -1) : undefined}
        onFocus={
          onFocusCell ? (event) => onFocusCell(cell.key, event) : undefined
        }
        onPointerDown={onFocusCell ? stopChildInteraction : undefined}
        onMouseDown={onFocusCell ? stopChildInteraction : undefined}
        className={resolveClassName(
          cell.props?.className,
          values ?? {},
          'react-aria-Cell',
        )}
        data-rac=""
        aria-colindex={start + 1}
        data-column-index={start}
        data-expanded={isExpanded || undefined}
        data-has-child-items={hasChildItems || undefined}
        data-level={level}
        data-tree-column={isTreeColumn || undefined}
      >
        {children ??
          (typeof content === 'function' ? content(values) : content)}
      </div>
    </div>
  );
});

const StaticRow = memo(function StaticRow({
  node,
  cells,
  columns,
  index,
  offset,
  isBeforeSelected,
  isSelected,
  isSelectionDisabled,
  isDisabled,
  selectionMode,
  hasChildItems,
  isExpanded,
  posInSet,
  setSize,
  columnWindow,
  measureElement,
}: {
  node: CollectionNode;
  cells: TableCellNode[];
  columns: StaticColumns;
  index: number;
  offset: number;
  isBeforeSelected: boolean;
  isSelected: boolean;
  isSelectionDisabled: boolean;
  isDisabled: boolean;
  selectionMode: string;
  hasChildItems: boolean;
  isExpanded: boolean;
  posInSet: number;
  setSize: number;
  columnWindow: ColumnWindow;
  measureElement: (element: Element | null) => void;
}) {
  const { columnWidths, estimatedRowHeight } = useContext(WindowedTableContext);
  const wrapperRef = useCallback(
    (element: HTMLDivElement | null) => {
      measureElement(element);
      if (element && SKIP_FAR_ROW_PAINT) {
        requestAnimationFrame(() =>
          requestAnimationFrame(() =>
            element.style.setProperty('content-visibility', 'auto'),
          ),
        );
      }
    },
    [measureElement],
  );
  const level = (node.level ?? 0) + 1;
  const hasSelection = selectionMode !== 'none';
  const isTree = columns.treeIndex != null;
  const values = {
    isSelected,
    isDisabled,
    isFocused: false,
    isFocusVisible: false,
    isFocusVisibleWithin: false,
    isHovered: false,
    isPressed: false,
    isDragging: false,
    isDropTarget: false,
    selectionMode,
    id: node.key,
    level,
    hasChildItems,
    isExpanded,
  };
  const selectionCellKey = internalCellKey(node.key, 'selection');
  const columnKeyAt = (index: number) => columns.keys[index];
  const id = useId();
  const rowHeaderIds =
    cells
      .filter((cell) => columns.rowHeaders.has(cell.colIndex ?? cell.index))
      .map((cell) => `${id}-${cell.colIndex ?? cell.index}`)
      .join(' ') || undefined;
  const labelledBy = (ownId: string) =>
    rowHeaderIds ? `${ownId} ${rowHeaderIds}` : undefined;
  const chevronLabelledBy = labelledBy(`${id}-chevron`);
  const buttonSlots = useMemo(
    () => ({
      slots: {
        [DEFAULT_SLOT]: {},
        chevron: {
          id: `${id}-chevron`,
          isDisabled,
          excludeFromTabOrder: true,
          preventFocusOnPress: true,
          'aria-label': isExpanded ? 'Collapse' : 'Expand',
          'aria-labelledby': chevronLabelledBy,
        },
        drag: {},
      },
    }),
    [id, isDisabled, isExpanded, chevronLabelledBy],
  );
  return (
    <div
      role="presentation"
      data-index={index}
      data-static-row=""
      data-before-selected={isBeforeSelected || undefined}
      ref={wrapperRef}
      style={
        SKIP_FAR_ROW_PAINT
          ? {
              ...rowWrapperStyle(offset),
              containIntrinsicSize: `auto ${estimatedRowHeight}px`,
            }
          : rowWrapperStyle(offset)
      }
    >
      <div
        {...getDataAttributes(node.props)}
        role="row"
        className={resolveClassName(
          node.props?.className,
          values,
          'react-aria-Row',
        )}
        style={
          {
            '--table-row-level': level,
            ...node.props?.style,
          } as CSSProperties
        }
        data-rac=""
        aria-labelledby={rowHeaderIds}
        aria-rowindex={isTree ? undefined : index + 1 + columns.headerRowCount}
        aria-level={isTree ? level : undefined}
        aria-expanded={isTree && hasChildItems ? isExpanded : undefined}
        aria-posinset={isTree ? posInSet : undefined}
        aria-setsize={isTree ? setSize : undefined}
        aria-selected={hasSelection ? isSelected : undefined}
        aria-disabled={isDisabled || undefined}
        data-selected={isSelected || undefined}
        data-disabled={isDisabled || undefined}
        data-selection-mode={hasSelection ? selectionMode : undefined}
        data-expanded={isExpanded || undefined}
        data-has-child-items={hasChildItems || undefined}
        data-level={level}
      >
        <CollectionRendererContext.Provider value={DefaultCollectionRenderer}>
          <ButtonContext.Provider value={buttonSlots}>
            {renderWindowedCells(
              cells,
              (cell, start) =>
                isInColumnWindow(columnWindow, start, cell.colSpan ?? 1) ||
                columns.rowHeaders.has(start) ||
                isInternalColumn(columns.keys[start]) ||
                Boolean(columnWindow.cellsInUse.get(node.key)?.has(start)),
              (index) => columnWidths.get(columns.keys[index] ?? '') ?? 0,
              (cell) => {
                const start = cell.colIndex ?? cell.index;
                const isTreeColumn = cell.index === columns.treeIndex;
                const needsValues =
                  typeof cell.props?.className === 'function' ||
                  typeof cell.props?.children === 'function';
                return (
                  <StaticCell
                    key={cell.key}
                    cell={cell}
                    width={cellWidth(cell, columnKeyAt, columnWidths)}
                    id={`${id}-${start}`}
                    isRowHeader={columns.rowHeaders.has(start)}
                    level={level}
                    isExpanded={isExpanded}
                    hasChildItems={hasChildItems}
                    isTreeColumn={isTreeColumn}
                    values={
                      needsValues
                        ? { ...values, columnIndex: start, isTreeColumn }
                        : undefined
                    }
                  >
                    {cell.key === selectionCellKey ? (
                      <StaticSelectionCheckbox
                        id={`${id}-selection`}
                        labelledBy={labelledBy(`${id}-selection`)}
                        isSelected={isSelected}
                        isDisabled={isSelectionDisabled}
                      />
                    ) : undefined}
                  </StaticCell>
                );
              },
            )}
          </ButtonContext.Provider>
        </CollectionRendererContext.Provider>
      </div>
    </div>
  );
});

export function WindowedRows({
  collection,
  parent,
  flat,
  focusedKeys,
}: Pick<BranchProps, 'collection' | 'parent'> & {
  flat?: FlatBody;
  focusedKeys?: Set<Key> | null;
}) {
  const { columnWidths, estimatedRowHeight, totalWidth, skeletonStyle } =
    useContext(WindowedTableContext);
  const persisted = useContext(PersistedKeysContext);
  const persistedKeys = flat ? focusedKeys : persisted;
  const layoutStateRef = useContext(LayoutStateContext);
  const [rowsSnapshot, setRowsSnapshot] = useState(() => ({
    collection,
    parent,
    rows:
      flat?.collection.rows ??
      Array.from(collection.getChildren?.(parent.key) ?? []),
  }));
  let snapshot = rowsSnapshot;
  if (snapshot.collection !== collection || snapshot.parent !== parent) {
    const nextRows =
      flat?.collection.rows ??
      Array.from(collection.getChildren?.(parent.key) ?? []);
    const isSame =
      nextRows.length === snapshot.rows.length &&
      nextRows.every((row, index) => row === snapshot.rows[index]);
    snapshot = { collection, parent, rows: isSame ? snapshot.rows : nextRows };
    setRowsSnapshot(snapshot);
  }
  const rows = snapshot.rows;
  const liveState = useContext(TableStateContext);
  const staticState = useDeferredValue(liveState);
  const staticManager = staticState?.selectionManager;
  const focusedRowKey = getFocusedRowKey(liveState);
  const treeColumn = liveState?.treeColumn ?? null;
  const columnsSignature = useMemo(
    () => getColumnsSignature(collection as TableCollection),
    [collection],
  );
  const staticColumns = useMemo<StaticColumns>(() => {
    const [headerRowCount, columns] = JSON.parse(columnsSignature) as [
      number,
      [Key, number][],
    ];
    const keys = columns.map(([key]) => key);
    const treeIndex = treeColumn == null ? -1 : keys.indexOf(treeColumn);
    return {
      headerRowCount,
      keys,
      rowHeaders: new Set(
        columns.flatMap(([, isRowHeader], index) =>
          isRowHeader ? [index] : [],
        ),
      ),
      treeIndex: treeIndex < 0 ? null : treeIndex,
    };
  }, [columnsSignature, treeColumn]);
  const indexByKey = useMemo(
    () =>
      flat?.collection.indexByKey ??
      new Map(rows.map((row, index) => [row.key, index])),
    [flat?.collection, rows],
  );
  const sizerRef = useRef<HTMLDivElement>(null);
  const rowsRef = useRef(rows);
  const selectionManagerRef = useRef(liveState?.selectionManager);
  const pressedPointersRef = useRef<Set<number>>(new Set());
  const heldLightCellRef = useRef<Key | null>(null);
  const lastFocusedControlsRef = useRef(new WeakMap<Element, HTMLElement>());
  const pointerInputRef = useRef(false);
  const pressedCellRef = useRef<Element | null>(null);
  const [sizerCallbackRef, scrollMargin] = useWindowScrollMargin(sizerRef);
  const offsets = useMemo(
    () =>
      columnOffsets(
        staticColumns.keys.map((key) => columnWidths.get(key) ?? 0),
      ),
    [staticColumns.keys, columnWidths],
  );
  const [columnWindow, setColumnWindow] = useState<ColumnWindow>(() =>
    typeof window === 'undefined'
      ? ALL_COLUMNS
      : {
          ...getColumnRange(offsets, 0, window.innerWidth),
          cellsInUse: new Map(),
        },
  );
  const columnWindowRef = useRef(columnWindow);
  useEffect(() => {
    const container = sizerRef.current?.parentElement;
    const scroller = container?.closest<HTMLElement>(BODY_SCROLL);
    if (!container || !scroller) return;
    let measuredOffsets: number[];
    let viewportWidth: number;
    const update = () => {
      const range = getColumnRange(
        measuredOffsets,
        scroller.scrollLeft,
        viewportWidth,
      );
      const current = columnWindowRef.current;
      if (range.first === current.first && range.last === current.last) {
        return;
      }
      columnWindowRef.current = {
        ...range,
        cellsInUse: getCellsInUse(container, rowsRef.current),
      };
      setColumnWindow(columnWindowRef.current);
    };
    const measure = () => {
      measuredOffsets = columnOffsets(
        Array.from(
          scroller.querySelectorAll<HTMLElement>('[role=columnheader]'),
          (header) => parseFloat(header.style.width) || 0,
        ),
      );
      viewportWidth = scroller.clientWidth || window.innerWidth;
      update();
    };
    const observer = new ResizeObserver(measure);
    observer.observe(scroller);
    observer.observe(container);
    scroller.addEventListener('scroll', update, { passive: true });
    measure();
    return () => {
      observer.disconnect();
      scroller.removeEventListener('scroll', update);
    };
  }, [offsets]);
  const flatLayout = useMemo(
    () =>
      flat &&
      getFlatLayout(
        columnWindow,
        offsets,
        staticColumns.rowHeaders,
        flat.hasSelection,
      ),
    [flat, columnWindow, offsets, staticColumns.rowHeaders],
  );
  const columnCount = staticColumns.keys.length;
  const cellsPerRow =
    flatLayout?.indexes.length ??
    Math.min(
      columnCount,
      columnWindow.last -
        columnWindow.first +
        1 +
        staticColumns.rowHeaders.size +
        1,
    );
  const renderWindowOptions = useMemo(
    () => getRenderWindowOptions(columnCount),
    [columnCount],
  );
  const renderWindow = useRenderWindow(renderWindowOptions);
  const persistedIndexes = useMemo(() => {
    if (!persistedKeys?.size) return [];
    const indexes = new Set<number>();
    for (const key of persistedKeys) {
      const rowKey = getRowKey(collection, key);
      const index = rowKey == null ? undefined : indexByKey.get(rowKey);
      if (index !== undefined) indexes.add(index);
    }
    return Array.from(indexes).sort((a, b) => a - b);
  }, [persistedKeys, collection, indexByKey]);
  const mergedRef = useRef<{
    base: number[];
    persisted: number[];
    result: number[];
  } | null>(null);
  const {
    rangeExtractor: windowRangeExtractor,
    follow,
    windowRef,
  } = renderWindow;
  const [catchUp, setCatchUp] = useState(0);
  const isCatchUpScheduledRef = useRef(false);
  const rangeExtractor = useCallback(
    (range: Range) => {
      let indexes: number[];
      const current = windowRef.current;
      if (
        catchUp >= 0 &&
        current &&
        current.end < range.count &&
        isScrollingFast()
      ) {
        if (!isCatchUpScheduledRef.current) {
          isCatchUpScheduledRef.current = true;
          afterFastScroll(() => {
            isCatchUpScheduledRef.current = false;
            setCatchUp((value) => value + 1);
          });
        }
        indexes = follow(
          range,
          FAST_SCROLL_LEAD_ROWS,
          Math.floor(
            FAST_SCROLL_NEW_CELLS_PER_FRAME / Math.max(1, cellsPerRow),
          ),
          flat?.canRecycle
            ? Math.min(
                current.indexes.length,
                range.endIndex -
                  range.startIndex +
                  1 +
                  2 * FAST_SCROLL_LEAD_ROWS,
              )
            : undefined,
        );
      } else {
        indexes = windowRangeExtractor(range);
      }
      let result = indexes;
      if (persistedIndexes.length) {
        const merged = mergedRef.current;
        if (
          merged &&
          merged.base === indexes &&
          merged.persisted === persistedIndexes
        ) {
          result = merged.result;
        } else {
          const first = indexes[0] ?? 0;
          const last = indexes.at(-1) ?? -1;
          const outside = persistedIndexes.filter(
            (index) => index < first || index > last,
          );
          result = outside.length
            ? [...indexes, ...outside].sort((a, b) => a - b)
            : indexes;
          mergedRef.current = {
            base: indexes,
            persisted: persistedIndexes,
            result,
          };
        }
      }
      return result;
    },
    [
      windowRangeExtractor,
      follow,
      windowRef,
      persistedIndexes,
      catchUp,
      cellsPerRow,
      flat?.canRecycle,
    ],
  );
  const getItemKey = useCallback(
    (index: number) => rows[index]?.key ?? index,
    [rows],
  );
  const estimateSize = useCallback(
    () => estimatedRowHeight,
    [estimatedRowHeight],
  );
  const virtualizer = useQuietWindowVirtualizer({
    count: rows.length,
    estimateSize,
    scrollMargin,
    getItemKey,
    rangeExtractor,
  });
  renderWindow.scrollStateRef.current = virtualizer;
  useGrowRenderWindowWhenIdle(
    renderWindow,
    virtualizer.isScrolling,
    rows.length,
    false,
  );
  useLayoutEffect(() => {
    layoutStateRef.current = {
      virtualizer,
      scrollMargin,
      indexByKey,
      collection,
      totalWidth,
    };
    rowsRef.current = rows;
    selectionManagerRef.current = liveState?.selectionManager;
    if (liveState?.selectionManager.focusedKey !== heldLightCellRef.current) {
      heldLightCellRef.current = null;
    }
  });

  const visibleRange = virtualizer.calculateRange();
  const visibleStart = visibleRange?.startIndex ?? 0;
  const visibleEnd = visibleRange?.endIndex ?? -1;
  const [liveKeys, setLiveKeys] = useState<ReadonlySet<Key>>(() => {
    const initialRows =
      typeof window === 'undefined'
        ? 0
        : Math.ceil(window.innerHeight / estimatedRowHeight) + LIVE_MARGIN;
    return new Set(rows.slice(0, initialRows).map((row) => row.key));
  });
  const isScrolling = virtualizer.isScrolling;
  useEffect(() => {
    if (isScrolling || visibleEnd < visibleStart) return;
    const first = Math.max(0, visibleStart - LIVE_MARGIN);
    const last = Math.min(rows.length - 1, visibleEnd + LIVE_MARGIN);
    const center = (visibleStart + visibleEnd) / 2;
    const missing: number[] = [];
    for (let index = first; index <= last; index++) {
      const key = rows[index]?.key;
      if (key != null && !liveKeys.has(key)) missing.push(index);
    }
    let update: ((current: ReadonlySet<Key>) => ReadonlySet<Key>) | null = null;
    let promoted: Key[] = [];
    let delay = SETTLE_DELAY_MS;
    if (missing.length) {
      missing.sort((a, b) => Math.abs(a - center) - Math.abs(b - center));
      const batch = missing.slice(0, SETTLE_BATCH);
      promoted = batch.flatMap((index) => rows[index]?.key ?? []);
      update = addKeys(promoted);
      if (batch.some((index) => index >= visibleStart && index <= visibleEnd)) {
        delay = 0;
      }
    } else {
      const stale: Key[] = [];
      for (const key of liveKeys) {
        const index = indexByKey.get(key);
        if (
          index === undefined ||
          index < visibleStart - KEEP_LIVE_MARGIN ||
          index > visibleEnd + KEEP_LIVE_MARGIN
        ) {
          stale.push(key);
        }
        if (stale.length >= SETTLE_BATCH) break;
      }
      if (stale.length) {
        update = deleteKeys(stale);
        delay = SETTLE_DELAY_MS * 2;
      }
    }
    if (!update) return;
    const next = update;
    let timeout: ReturnType<typeof setTimeout>;
    const apply = () => {
      const container = sizerRef.current?.parentElement;
      if (pressedPointersRef.current.size) {
        timeout = setTimeout(apply, SETTLE_DELAY_MS);
        return;
      }
      startTransition(() =>
        setLiveKeys((current) => {
          const inUse =
            container && promoted.length
              ? getStaticRowsInUse(container, rowsRef.current)
              : null;
          return inUse?.size
            ? addKeys(promoted.filter((key) => !inUse.has(key)))(current)
            : next(current);
        }),
      );
    };
    timeout = setTimeout(apply, delay);
    return () => clearTimeout(timeout);
  }, [isScrolling, visibleStart, visibleEnd, liveKeys, rows, indexByKey]);

  useEffect(() => {
    const container = sizerRef.current?.parentElement;
    if (!container) return;
    const getStaticRow = (target: EventTarget | null) => {
      const element =
        target instanceof Element
          ? target.closest<HTMLElement>('[data-static-row]')
          : null;
      const key = element
        ? rowsRef.current[Number(element.dataset.index)]?.key
        : undefined;
      return element && key != null
        ? { index: element.dataset.index, key }
        : null;
    };
    const promote = (event: PointerEvent) => {
      if (
        event.pointerType !== 'mouse' ||
        event.buttons !== 0 ||
        (event.movementX === 0 && event.movementY === 0)
      ) {
        return;
      }
      const row = getStaticRow(event.target);
      if (row && !getStaticRowsInUse(container, rowsRef.current).has(row.key)) {
        flushSync(() => setLiveKeys(addKeys([row.key])));
      }
    };
    const getStaticTarget = (event: Event) => {
      const target = event.target instanceof Element ? event.target : null;
      const rowElement = target?.closest('[role=row]') ?? null;
      const row = getStaticRow(rowElement);
      if (!row || !target || !rowElement) return null;
      const inRow = (element: Element | null) =>
        element && rowElement.contains(element) ? element : null;
      const slot = inRow(target.closest(REPLAYED_SLOTS))?.getAttribute('slot');
      if (!slot && inRow(target.closest(NATIVE_CONTROLS))) return null;
      return {
        row,
        slot,
        columnIndex: inRow(target.closest('[aria-colindex]'))?.getAttribute(
          'aria-colindex',
        ),
      };
    };
    const pressed = pressedPointersRef.current;
    let longPress: {
      key: Key;
      timer: ReturnType<typeof setTimeout> | null;
    } | null = null;
    const endLongPress = () => {
      if (longPress?.timer) clearTimeout(longPress.timer);
      longPress = null;
    };
    const press = (event: PointerEvent) => {
      if (!(event.target instanceof Element)) return;
      if (!container.contains(event.target)) return;
      pressed.add(event.pointerId);
      pointerInputRef.current = true;
      pressedCellRef.current =
        event.button === 2 ? null : event.target.closest('[role=gridcell]');
      endLongPress();
      const hit = event.pointerType === 'touch' ? getStaticTarget(event) : null;
      if (!hit || hit.slot === 'chevron') return;
      const { key } = hit.row;
      const timer = setTimeout(() => {
        const manager = selectionManagerRef.current;
        if (longPress?.timer !== timer) return;
        if (!manager?.canSelectItem(key)) {
          longPress = null;
          return;
        }
        longPress.timer = null;
        manager.setSelectionBehavior('toggle');
        manager.select(key, event);
      }, LONG_PRESS_MS);
      longPress = { key, timer };
    };
    const release = (event: PointerEvent) => {
      pressed.delete(event.pointerId);
      pressedCellRef.current = null;
      if (longPress?.timer) endLongPress();
    };
    const releaseAll = () => {
      pressed.clear();
      pressedCellRef.current = null;
      endLongPress();
    };
    const markKeyboardInput = () => {
      pointerInputRef.current = false;
      pressedCellRef.current = null;
    };
    const blockContextMenu = (event: Event) => {
      if (longPress) event.preventDefault();
    };
    const keepFocusInStaticRow = (event: FocusEvent) => {
      const manager = selectionManagerRef.current;
      const row = getStaticRow(event.target);
      if (!manager || !row) return;
      manager.setFocusedKey(row.key);
      manager.setFocused(true);
    };
    const replayClick = (event: MouseEvent) => {
      const hit = getStaticTarget(event);
      if (!hit) return;
      const { row, slot, columnIndex } = hit;
      if (longPress?.key === row.key && !longPress.timer) {
        longPress = null;
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      const isPointerClick =
        event.detail > 0 &&
        event.buttons === 0 &&
        (event as PointerEvent).pointerType !== '';
      flushSync(() => setLiveKeys(addKeys([row.key])));
      const liveRow = container.querySelector<HTMLElement>(
        `[data-index="${row.index}"]:not([data-static-row]) [role=row]`,
      );
      const slotted = slot
        ? liveRow?.querySelector<HTMLElement>(`[slot="${slot}"]`)
        : null;
      const input = slotted?.querySelector('input');
      const replayTarget = slot ? (input ?? slotted) : liveRow;
      if (!replayTarget) return;
      event.preventDefault();
      event.stopPropagation();
      const cell = columnIndex
        ? liveRow?.querySelector<HTMLElement>(
            `[aria-colindex="${columnIndex}"]`,
          )
        : null;
      const focusTarget = slot ? input : (cell ?? liveRow);
      if (isPointerClick) focusTarget?.focus({ preventScroll: true });
      replayTarget.dispatchEvent(
        new MouseEvent('click', {
          bubbles: true,
          cancelable: true,
          view: event.view,
          altKey: event.altKey,
          ctrlKey: event.ctrlKey,
          metaKey: event.metaKey,
          shiftKey: event.shiftKey,
        }),
      );
      if (isPointerClick) setInteractionModality('pointer');
    };
    const restoreLightCellFocus = (event: Event) => {
      if (event.target instanceof Element && event.target.closest(LIGHT_CELL)) {
        event.stopPropagation();
      }
    };
    const keepArrowKeysInLightCell = (event: KeyboardEvent) => {
      const target = event.target instanceof HTMLElement ? event.target : null;
      if (!target || !event.key.startsWith('Arrow') || event.altKey) return;
      if (target.matches(LIGHT_CELL)) {
        const first =
          event.key === 'ArrowRight' ? getFocusables(target)[0] : undefined;
        if (!first) return;
        event.preventDefault();
        event.stopPropagation();
        focusControl(first);
        return;
      }
      const cell = target.parentElement?.closest(LIGHT_CELL);
      if (!cell) return;
      event.preventDefault();
      event.stopPropagation();
      const step = ARROW_STEPS[event.key] ?? 0;
      const focusables = step ? getFocusables(cell) : [];
      const index = focusables.indexOf(target);
      const next = index < 0 ? undefined : focusables[index + step];
      if (next) {
        focusControl(next);
      } else {
        cell.parentElement?.dispatchEvent(new KeyboardEvent(event.type, event));
      }
    };
    container.addEventListener('pointermove', promote);
    window.addEventListener('pointerdown', press, true);
    container.addEventListener(RESTORE_FOCUS_EVENT, restoreLightCellFocus);
    container.addEventListener('keydown', keepArrowKeysInLightCell, true);
    container.addEventListener('contextmenu', blockContextMenu);
    container.addEventListener('click', replayClick, true);
    container.addEventListener('focusin', keepFocusInStaticRow, true);
    window.addEventListener('keydown', markKeyboardInput, true);
    window.addEventListener('pointerup', release, true);
    window.addEventListener('pointercancel', release, true);
    window.addEventListener('blur', releaseAll);
    return () => {
      container.removeEventListener('pointermove', promote);
      window.removeEventListener('pointerdown', press, true);
      container.removeEventListener(RESTORE_FOCUS_EVENT, restoreLightCellFocus);
      container.removeEventListener('keydown', keepArrowKeysInLightCell, true);
      container.removeEventListener('contextmenu', blockContextMenu);
      container.removeEventListener('click', replayClick, true);
      container.removeEventListener('focusin', keepFocusInStaticRow, true);
      window.removeEventListener('keydown', markKeyboardInput, true);
      window.removeEventListener('pointerup', release, true);
      window.removeEventListener('pointercancel', release, true);
      window.removeEventListener('blur', releaseAll);
      releaseAll();
    };
  }, []);

  const lightCells = useMemo<LightCells>(
    () => ({
      focus: (key, event) => {
        const cell = event.currentTarget;
        if (event.target !== cell) {
          if (event.target instanceof HTMLElement) {
            lastFocusedControlsRef.current.set(cell, event.target);
          }
          if (!pointerInputRef.current) return;
        } else if (
          !(event.relatedTarget instanceof Node) ||
          !cell.contains(event.relatedTarget)
        ) {
          requestAnimationFrame(() => {
            if (document.activeElement !== cell) return;
            const control = lastFocusedControlsRef.current.get(cell);
            const next =
              control && cell.contains(control)
                ? control
                : getFocusables(cell)[0];
            next?.focus({ preventScroll: true });
          });
        }
        heldLightCellRef.current = key;
        selectionManagerRef.current?.setFocusedKey(key);
      },
      isHeld: (key) => heldLightCellRef.current === key,
      getActiveCell: () => {
        if (pressedCellRef.current?.isConnected) return pressedCellRef.current;
        const active = document.activeElement;
        const container = sizerRef.current?.parentElement;
        return active && container?.contains(active)
          ? active.closest('[role=gridcell]')
          : null;
      },
    }),
    [],
  );

  const items = virtualizer.getVirtualItems();
  const pool = useRowSlots(virtualizer, flat, liveKeys, focusedRowKey);
  let staticRowsInUse: ReadonlySet<Key> | null = null;
  const isStaticRowInUse = (key: Key) => {
    const container = sizerRef.current?.parentElement;
    if (!container) return false;
    staticRowsInUse ??= getStaticRowsInUse(container, rowsRef.current);
    return staticRowsInUse.has(key);
  };
  const physical = pool?.slots.map((slot) => slot.item) ?? items;
  const renderedRows = physical.map((item, position) => {
    const slot = pool?.slots[position];
    const row = rows[item.index];
    if (!row) return null;
    const offset = item.start - scrollMargin;
    const isLive =
      liveKeys.has(row.key) ||
      ((row.key === focusedRowKey || Boolean(persistedKeys?.has(row.key))) &&
        !isStaticRowInUse(row.key));
    const nextKey = rows[item.index + 1]?.key;
    if (flat && flatLayout) {
      const manager = isLive ? liveState?.selectionManager : staticManager;
      const touch =
        pool && !isLive && slot?.reusable
          ? () => pool.touch(row.key)
          : undefined;
      return (
        <div
          key={slot ? `pool:${slot.id}` : `row:${row.key}`}
          onPointerDownCapture={touch}
          onFocusCapture={touch}
          onMouseEnter={touch}
          role="presentation"
          data-index={item.index}
          data-static-row={isLive ? undefined : ''}
          data-before-selected={
            (nextKey != null && manager?.isSelected(nextKey)) || undefined
          }
          style={rowWrapperStyle(offset)}
          ref={slot?.measure ?? virtualizer.measureElement}
        >
          <FlatRow
            body={flat}
            row={flat.collection.rows[item.index]!}
            layout={flatLayout}
            lightCells={lightCells}
            live={isLive}
            selected={manager?.isSelected(row.key) ?? false}
            disabled={manager?.isDisabled(row.key) ?? false}
          />
        </div>
      );
    }
    if (isLive) {
      return (
        <WindowedRow
          key={row.key}
          node={row}
          index={item.index}
          offset={offset}
          isBeforeSelected={
            nextKey != null &&
            Boolean(liveState?.selectionManager.isSelected(nextKey))
          }
          measureElement={virtualizer.measureElement}
        />
      );
    }
    const tree = getTreeRow(collection as TableCollection, row);
    return (
      <StaticRow
        key={row.key}
        node={row}
        cells={getStaticCells(collection as TableCollection, row)}
        columns={staticColumns}
        index={item.index}
        offset={offset}
        isBeforeSelected={
          nextKey != null && Boolean(staticManager?.isSelected(nextKey))
        }
        isSelected={staticManager?.isSelected(row.key) ?? false}
        isSelectionDisabled={
          staticManager ? !staticManager.canSelectItem(row.key) : true
        }
        isDisabled={staticManager?.isDisabled(row.key) ?? false}
        selectionMode={staticManager?.selectionMode ?? 'none'}
        hasChildItems={tree.hasChildItems}
        isExpanded={tree.isExpanded}
        posInSet={tree.posInSet}
        setSize={tree.setSize}
        columnWindow={columnWindow}
        measureElement={virtualizer.measureElement}
      />
    );
  });

  return (
    <>
      <div
        ref={sizerCallbackRef}
        aria-hidden
        data-panel-table-skeleton=""
        style={{ ...skeletonStyle, height: virtualizer.getTotalSize() }}
      />
      <LightCellsContext.Provider value={lightCells}>
        <ColumnWindowContext.Provider value={columnWindow}>
          {renderedRows}
        </ColumnWindowContext.Provider>
      </LightCellsContext.Provider>
    </>
  );
}

export function HeaderCells({
  collection,
  parent,
}: Pick<BranchProps, 'collection' | 'parent'>) {
  const { columnWidths } = useContext(WindowedTableContext);
  return Array.from(collection.getChildren?.(parent.key) ?? [], (node) => {
    const column = node as TableCellNode;
    return (
      <div
        key={column.key}
        role="columnheader"
        data-key={column.key}
        aria-colindex={(column.colIndex ?? column.index) + 1}
        aria-label={column.textValue}
        style={{ flex: 'none', width: columnWidths.get(column.key) }}
      />
    );
  });
}

function WindowedCollectionBranch(props: BranchProps) {
  if (props.parent.type === 'headerrow') {
    return <HeaderCells collection={props.collection} parent={props.parent} />;
  }
  if (props.parent.type === 'tablebody') {
    return <WindowedRows collection={props.collection} parent={props.parent} />;
  }
  if (props.parent.type === 'item') {
    return <RowCells collection={props.collection} parent={props.parent} />;
  }
  return <DefaultCollectionRenderer.CollectionBranch {...props} />;
}

export function WindowedTable({
  columnWidths,
  totalWidth,
  estimatedRowHeight,
  headingHeight,
  skeletonStyle,
  children,
}: PropsWithChildren<WindowedTableOptions>) {
  const layoutStateRef = useRef<LayoutState | null>(null);
  const renderer = useMemo<CollectionRenderer>(
    () => ({
      isVirtualized: true,
      layoutDelegate: createLayoutDelegate(layoutStateRef),
      CollectionRoot: WindowedCollectionRoot,
      CollectionBranch: WindowedCollectionBranch,
    }),
    [],
  );
  const options = useMemo(
    () => ({
      columnWidths,
      totalWidth,
      estimatedRowHeight,
      headingHeight,
      skeletonStyle,
    }),
    [
      columnWidths,
      totalWidth,
      estimatedRowHeight,
      headingHeight,
      skeletonStyle,
    ],
  );
  return (
    <CollectionRendererContext.Provider value={renderer}>
      <LayoutStateContext.Provider value={layoutStateRef}>
        <WindowedTableContext.Provider value={options}>
          <WindowedCellsContext.Provider value>
            {children}
          </WindowedCellsContext.Provider>
        </WindowedTableContext.Provider>
      </LayoutStateContext.Provider>
    </CollectionRendererContext.Provider>
  );
}
