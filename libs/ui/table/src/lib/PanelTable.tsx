import {
  ComponentProps,
  CSSProperties,
  ReactElement,
  ReactNode,
  RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Table as AriaTable,
  TableBody as AriaTableBody,
  TableProps as AriaTableProps,
  ColumnProps as AriaColumnProps,
  Column as AriaColumn,
  CollectionRendererContext,
  DefaultCollectionRenderer,
  ResizableTableContainer,
  Toolbar as AriaToolbar,
} from 'react-aria-components';
import type {
  CollectionRenderer,
  Key,
  SortDescriptor,
} from 'react-aria-components';
import { EmptyStateGhostRowsContext } from '@restate/ui-empty-state';
import { useHeldWhileLoading } from '@restate/ui-loading';
import {
  SnapshotTimeProvider,
  useSnapshotTime,
} from '@restate/util-snapshot-time';
import { tv } from '@restate/util-styles';
import {
  createPath,
  resolvePath,
  type To,
  useHref,
  useLocation,
  useNavigate,
} from 'react-router';
import {
  ResetWidths,
  TableColumns,
  type TableColumnSelection,
} from './TableColumns';
import { Cell, Row, spacerCellStyles, type RowDataAttributes } from './Row';
import { Column, TableHeader, TableBody } from './Table';
import { getNextSortDescriptor } from './sort';
import { FlatTable } from './window/FlatTable';
import { GhostRows } from './GhostRows';
import { WindowedTable } from './WindowedTable';
import { ScrollEdgeButtons, ScrollEdgeFades } from './ScrollEdges';
import {
  columnKey,
  fromColumnKey,
  SELECTION_COLUMN_KEY,
  tableBodyKeyProps,
} from './keys';
import {
  readColumnWidths,
  readHiddenColumns,
  resetColumnWidths,
  saveHiddenColumns,
  saveColumnWidths,
  type ColumnWidths,
} from './columnWidthsStorage';
import {
  keepIfSame,
  LEFT_SPACER_ID,
  measureColumnWidths,
  RIGHT_SPACER_ID,
  SPACER_WIDTH,
  syncDataTableColumns,
} from './columnSync';

export interface PanelTableColumn<TId extends string = string> {
  id: TId;
  name: ReactNode;
  menuLabel?: string;
  numeric?: boolean;
  isRowHeader?: boolean;
  allowsSorting?: boolean;
  preferredSortDirection?: SortDescriptor['direction'];
  sortDirections?: readonly SortDescriptor['direction'][];
  defaultWidth?: AriaColumnProps['defaultWidth'];
  width?: number;
  minWidth?: number;
  maxWidth?: number;
  hideLabel?: boolean;
}

export interface PanelTableProps<
  T extends { id: string },
  TColId extends string = string,
> extends Pick<
  AriaTableProps,
  | 'aria-label'
  | 'selectionMode'
  | 'selectedKeys'
  | 'disabledKeys'
  | 'onRowAction'
  | 'treeColumn'
  | 'expandedKeys'
  | 'defaultExpandedKeys'
  | 'onExpandedChange'
> {
  sortDescriptor?: SortDescriptor;
  onSortChange?: (descriptor: SortDescriptor | undefined) => void;
  columnWidthsStorageKey?: string;
  allowColumnSelection?: boolean;
  columnSelection?: TableColumnSelection;
  getRowHref?: (id: Key) => To | undefined;
  columns: PanelTableColumn<TColId>[];
  items: T[];
  listKey?: string;
  isLoading?: boolean;
  error?: Error | null;
  numOfRows?: number;
  emptyPlaceholder?: ReactNode;
  bodyDependencies?: unknown[];
  bodyKey?: string | number;
  onSelectionChange?: (keys: Set<Key>) => void;
  renderCell: (row: T, col: PanelTableColumn<TColId>) => ReactElement;
  renderChildRows?: (row: T, columns: PanelTableColumn[]) => ReactNode;
  canExpandRow?: (row: T) => boolean;
  rowClassName?: string | ((row: T) => string);
  rowDataAttributes?: (row: T) => RowDataAttributes;
  canRecycleRow?: (row: T) => boolean;
  getRowHeaderText?: (row: T, column: PanelTableColumn<TColId>) => string;
  rowDependencies?: unknown[];
  toolbar?: ReactNode;
  toolbarWrapperClassName?: string;
  toolbarClassName?: string;
  virtualized?: boolean;
  estimatedRowHeight?: number;
  bodyHeadingHeight?: number;
  bodyContainerClassName?: string;
  caption?: ReactNode;
  footer?: ReactNode;
}

const SELECTION_WIDTH = 36;
const SETTINGS_WIDTH = 36;

function toNumericWidths(widths: Map<Key, number | string>) {
  const numericWidths = new Map<Key, number>();
  widths.forEach((size, key) => {
    if (typeof size === 'number') numericWidths.set(key, size);
  });
  return numericWidths;
}

function StickyHeaderBranch(
  props: ComponentProps<CollectionRenderer['CollectionBranch']>,
) {
  if (props.parent.type === 'tablebody') return null;
  return <DefaultCollectionRenderer.CollectionBranch {...props} />;
}

const stickyHeaderRenderer: CollectionRenderer = {
  ...DefaultCollectionRenderer,
  CollectionBranch: StickyHeaderBranch,
};

const styles = tv({
  slots: {
    stickyHeaderWrapper:
      'sticky top-[calc(var(--cp-toolbar-top,0px)+var(--cp-toolbar-height,0px)+0.5rem-var(--cp-toolbar-tuck,0px))] z-40 mx-2 mt-[calc(0.5rem+var(--cp-toolbar-tuck,0px))] -mb-9 flex h-9 items-center',
    stickyHeaderBackdrop:
      'pointer-events-none absolute inset-0 rounded-xl border border-default bg-subtle bg-linear-to-b from-(--sheen-emphasis)/70 to-muted/80 shadow-[inset_0_2px_0_0_--theme(--box-shadow-color-edge/95%),0_2px_5px_-1px_--theme(--box-shadow-color-default/8%),0_4px_10px_-3px_--theme(--box-shadow-color-default/6%)]',
    stickyHeaderContent: 'relative h-full min-w-0 flex-1 overflow-hidden',
    stickyHeaderScroll:
      'relative h-full [scrollbar-width:none] overflow-x-auto overflow-y-hidden in-data-scroll-end:mask-r-from-[calc(100%-3.5rem)] in-data-scroll-end:mask-r-to-[calc(100%-1.75rem)] in-data-scroll-start:mask-l-from-[calc(100%-3.5rem)] in-data-scroll-start:mask-l-to-[calc(100%-1.75rem)] [&::-webkit-scrollbar]:hidden',
    stickyHeaderTable: 'w-full border-separate border-spacing-0',
    stickyHeaderInner:
      'static z-auto bg-transparent drop-shadow-none backdrop-blur-none backdrop-saturate-100 supports-[-moz-appearance:none]:bg-transparent supports-[-moz-appearance:none]:backdrop-filter-none [&_.checkbox]:border-default! [&_.checkbox]:shadow-[inset_0_0.5px_0.5px_0px_--theme(--box-shadow-color-default/8%)]!',
    stickyToolbarWrapper:
      'sticky top-[calc(var(--cp-toolbar-top,0px)+var(--cp-toolbar-height,0px)+3.25rem-var(--cp-toolbar-tuck,0px))] z-30 mx-2 mt-11 -mb-8 h-8',
    stickyToolbar:
      'relative flex h-full min-w-0 items-center gap-1.5 border-y border-accent bg-accent-subtle/90 px-2 text-xs backdrop-blur-3xl backdrop-saturate-200 supports-[-moz-appearance:none]:bg-accent-subtle supports-[-moz-appearance:none]:backdrop-filter-none',
    aroundBody: 'contents',
    dataTableScroll:
      '@container relative [scrollbar-width:thin] overflow-x-auto overflow-y-hidden [--panel-table-viewport-width:100cqw]',
    dataTableInner: 'w-full border-separate border-spacing-0',
    dataTableSpacerHeader:
      'invisible static z-auto h-(--panel-table-body-heading-height) w-[inherit] overflow-hidden bg-transparent drop-shadow-none backdrop-blur-none backdrop-saturate-100 supports-[-moz-appearance:none]:bg-transparent supports-[-moz-appearance:none]:backdrop-filter-none [&_[role=columnheader]]:overflow-hidden [&_[role=columnheader]]:border-0 [&_[role=columnheader]]:p-0 [&_th]:h-(--panel-table-body-heading-height) [&_th]:overflow-hidden [&_th]:border-0 [&_th]:p-0',
  },
  variants: {
    isHeld: {
      true: {
        aroundBody:
          '*:opacity-60 *:transition-opacity *:duration-100 *:ease-out',
        dataTableScroll: 'opacity-60 transition-opacity duration-100 ease-out',
      },
    },
    virtualized: {
      true: {
        dataTableScroll:
          '[&_:focus]:scroll-mt-[calc(var(--cp-toolbar-top,0px)+var(--cp-toolbar-height,0px)+var(--panel-table-focus-offset)-var(--cp-toolbar-tuck,0px))]',
        dataTableInner:
          'block [&_[data-panel-table-cell]>[role=gridcell]]:h-full [&_[data-panel-table-cell]>[role=rowheader]]:h-full [&_[data-panel-table-skeleton]]:relative [&_[data-panel-table-skeleton]]:[background-image:linear-gradient(to_top,var(--border-color-default)_1px,transparent_1px)] [&_[data-panel-table-skeleton]]:[background-size:var(--panel-table-skeleton-size)] [&_[data-panel-table-skeleton]]:[background-repeat:repeat-y] [&_[data-panel-table-skeleton]]:before:pointer-events-none [&_[data-panel-table-skeleton]]:before:absolute [&_[data-panel-table-skeleton]]:before:inset-0 [&_[data-panel-table-skeleton]]:before:bg-emphasis/70 [&_[data-panel-table-skeleton]]:before:[mask-image:var(--panel-table-skeleton)] [&_[data-panel-table-skeleton]]:before:[mask-size:var(--panel-table-skeleton-size)] [&_[data-panel-table-skeleton]]:before:[mask-repeat:repeat-y] [&_[data-panel-table-skeleton]]:before:content-[""] [&_[role=columnheader]]:box-border [&_[role=columnheader]]:h-full [&_[role=columnheader]]:w-full [&_[role=gridcell]]:box-border [&_[role=gridcell]]:min-h-[43px] [&_[role=gridcell]]:w-full [&_[role=gridcell]]:border-b! [&_[role=row]]:flex [&_[role=row]]:h-[inherit] [&_[role=row]]:w-[inherit] [&_[role=row]]:[content-visibility:visible] [&_[role=rowgroup]]:relative [&_[role=rowgroup]]:h-[inherit] [&_[role=rowgroup]]:w-[inherit] [&_[role=rowgroup]>[role=presentation]]:bg-subtle [&_[role=rowheader]]:box-border [&_[role=rowheader]]:min-h-[43px] [&_[role=rowheader]]:w-full [&_[role=rowheader]]:border-b!',
      },
    },
  },
});

type PanelTableViewProps<
  T extends { id: string },
  C extends string,
> = PanelTableProps<T, C> & {
  areLoadingRowsHidden: boolean;
  isHeld: boolean;
  shownListKey: RefObject<string | undefined>;
};

export function PanelTable<T extends { id: string }, C extends string = string>(
  props: PanelTableProps<T, C>,
) {
  const shownListKey = useRef(props.listKey);
  const snapshotTime = useSnapshotTime();
  const { value, isHeld, isSlow } = useHeldWhileLoading(
    { props, snapshotTime },
    Boolean(props.isLoading),
  );
  const viewProps: PanelTableViewProps<T, C> = {
    ...(isHeld
      ? {
          ...value.props,
          sortDescriptor: props.sortDescriptor,
          onSortChange: props.onSortChange,
          columnSelection: props.columnSelection,
          selectedKeys: props.selectedKeys,
          onSelectionChange: undefined,
          toolbar: props.toolbar,
        }
      : props),
    areLoadingRowsHidden: !isSlow,
    isHeld,
    shownListKey,
  };
  const { getRowHref, columnWidthsStorageKey } = viewProps;

  return (
    <SnapshotTimeProvider lastSnapshot={value.snapshotTime}>
      {getRowHref ? (
        <RoutedTable
          key={columnWidthsStorageKey}
          {...viewProps}
          getRowHref={getRowHref}
        />
      ) : (
        <PanelTableView key={columnWidthsStorageKey} {...viewProps} />
      )}
    </SnapshotTimeProvider>
  );
}

function RoutedTable<T extends { id: string }, C extends string>({
  getRowHref,
  onRowAction,
  ...props
}: PanelTableViewProps<T, C> & { getRowHref: (id: Key) => To | undefined }) {
  const navigate = useNavigate();
  const base = useHref('/');
  const { pathname } = useLocation();
  const origin = useRef<'row' | 'new-tab' | 'control'>('row');
  const capture = (event: React.MouseEvent | React.KeyboardEvent) => {
    const { target } = event;
    if (
      target instanceof Element &&
      target.closest(
        'a,button,input,label,select,textarea,[role="button"],[role="link"],[contenteditable]',
      )
    ) {
      origin.current = 'control';
      return;
    }
    if (
      event.type === 'click' &&
      !event.isTrusted &&
      origin.current === 'new-tab'
    )
      return;
    origin.current = event.metaKey || event.ctrlKey ? 'new-tab' : 'row';
  };
  return (
    <PanelTableView
      {...props}
      captureModifier={capture}
      onRowAction={(key) => {
        const action = origin.current;
        origin.current = 'row';
        if (action === 'control') return;
        const to = getRowHref(key);
        if (!to) {
          onRowAction?.(key);
          return;
        }
        if (action === 'new-tab') {
          const path = createPath(resolvePath(to, pathname));
          window.open(base.replace(/\/$/, '') + path, '_blank', 'noopener');
        } else {
          void navigate(to, {
            preventScrollReset: typeof to === 'object' && !to.pathname,
          });
        }
      }}
    />
  );
}

function PanelTableView<
  T extends { id: string },
  TColId extends string = string,
>({
  columns: allColumns,
  allowColumnSelection,
  columnSelection,
  captureModifier,
  items,
  listKey,
  renderCell,
  renderChildRows,
  canExpandRow,
  rowClassName,
  rowDataAttributes,
  canRecycleRow,
  getRowHeaderText,
  rowDependencies,
  selectionMode,
  selectedKeys,
  disabledKeys,
  onSelectionChange,
  onRowAction,
  sortDescriptor,
  onSortChange,
  columnWidthsStorageKey,
  treeColumn,
  expandedKeys,
  defaultExpandedKeys,
  onExpandedChange,
  isLoading,
  areLoadingRowsHidden,
  isHeld,
  shownListKey,
  error,
  numOfRows,
  emptyPlaceholder,
  bodyDependencies,
  bodyKey,
  toolbar,
  toolbarWrapperClassName,
  toolbarClassName,
  virtualized = true,
  estimatedRowHeight = 43,
  bodyHeadingHeight = 36,
  bodyContainerClassName,
  caption,
  footer,
  ...ariaProps
}: PanelTableViewProps<T, TColId> & {
  captureModifier?: (event: React.MouseEvent | React.KeyboardEvent) => void;
}) {
  const localSelection = allowColumnSelection && !columnSelection;
  const [hidden, setHidden] = useState(() =>
    localSelection && columnWidthsStorageKey
      ? readHiddenColumns(columnWidthsStorageKey)
      : new Set<string>(),
  );
  const sortedColumn = sortDescriptor?.column;
  const columns = useMemo(
    () =>
      !localSelection || hidden.size === 0
        ? allColumns
        : allColumns.filter(
            ({ id, isRowHeader, hideLabel }) =>
              isRowHeader ||
              hideLabel ||
              id === sortedColumn ||
              !hidden.has(id),
          ),
    [localSelection, allColumns, hidden, sortedColumn],
  );
  const ariaLabel = ariaProps['aria-label'];
  const isVirtualized = virtualized && items.length > 0;
  const {
    stickyHeaderWrapper,
    stickyHeaderBackdrop,
    stickyHeaderContent,
    stickyHeaderScroll,
    stickyHeaderTable,
    stickyHeaderInner,
    stickyToolbarWrapper,
    stickyToolbar,
    aroundBody,
    dataTableScroll,
    dataTableInner,
    dataTableSpacerHeader,
  } = styles({ virtualized: isVirtualized, isHeld });

  const [columnWidths, setColumnWidths] = useState<Map<Key, number>>(
    () => new Map(),
  );
  const [savedWidths, setSavedWidths] = useState<ColumnWidths>(() =>
    columnWidthsStorageKey
      ? readColumnWidths(columnWidthsStorageKey)
      : new Map(),
  );
  const [widthVersion, setWidthVersion] = useState(0);
  const resetWidths = () => {
    if (columnWidthsStorageKey) resetColumnWidths(columnWidthsStorageKey);
    setSavedWidths(new Map());
    setWidthVersion((version) => version + 1);
  };
  const controls =
    columnSelection || localSelection ? (
      <TableColumns
        selection={columnSelection}
        columns={allColumns}
        hidden={hidden}
        locked={
          columnSelection
            ? columnSelection.selected.length === 1
              ? columnSelection.selected[0]
              : undefined
            : sortedColumn?.toString()
        }
        onHiddenChange={(next) => {
          setHidden(next);
          if (columnWidthsStorageKey)
            saveHiddenColumns(columnWidthsStorageKey, next);
        }}
        onResetWidths={savedWidths.size ? resetWidths : undefined}
      />
    ) : savedWidths.size ? (
      <ResetWidths onReset={resetWidths} />
    ) : null;
  const lastColumn = columns.at(-1);
  const actionWidth =
    controls && lastColumn?.hideLabel ? lastColumn.width : undefined;
  const actionId = actionWidth ? lastColumn?.id : undefined;
  const settingsWidth = actionWidth ?? (controls ? SETTINGS_WIDTH : 0);
  const endInset = actionWidth ? 0 : settingsWidth;
  const rightSpacerWidth =
    columnWidths.get(columnKey(RIGHT_SPACER_ID)) ?? SPACER_WIDTH + endInset;
  const measureWidths = useCallback(
    (element: HTMLElement) => {
      const widths = measureColumnWidths(element, endInset);
      if (actionWidth && actionId) widths.set(columnKey(actionId), actionWidth);
      return widths;
    },
    [actionWidth, actionId, endInset],
  );
  const headerColumns = useMemo(
    () => (actionWidth ? columns.slice(0, -1) : columns),
    [columns, actionWidth],
  );
  const isResizingRef = useRef(false);
  const hasRows = items.length > 0;
  const [stickyHeaderScrollEl, setStickyHeaderScrollEl] =
    useState<HTMLDivElement | null>(null);
  const scrollEdgesElement = hasRows ? stickyHeaderScrollEl : null;
  const [dataTableScrollEl, setDataTableScrollEl] =
    useState<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!stickyHeaderScrollEl || !dataTableScrollEl) return;
    const echoes = new Map<HTMLElement, number>();
    const follow = (source: HTMLElement, target: HTMLElement) => () => {
      const echo = echoes.get(source);
      echoes.delete(source);
      if (echo === source.scrollLeft) return;
      const previous = target.scrollLeft;
      target.scrollLeft = source.scrollLeft;
      if (target.scrollLeft !== previous) {
        echoes.set(target, target.scrollLeft);
      }
    };
    const onBodyScroll = follow(dataTableScrollEl, stickyHeaderScrollEl);
    const onHeaderScroll = follow(stickyHeaderScrollEl, dataTableScrollEl);
    dataTableScrollEl.addEventListener('scroll', onBodyScroll, {
      passive: true,
    });
    stickyHeaderScrollEl.addEventListener('scroll', onHeaderScroll, {
      passive: true,
    });
    onHeaderScroll();
    return () => {
      dataTableScrollEl.removeEventListener('scroll', onBodyScroll);
      stickyHeaderScrollEl.removeEventListener('scroll', onHeaderScroll);
    };
  }, [dataTableScrollEl, stickyHeaderScrollEl]);

  useEffect(() => {
    if (!stickyHeaderScrollEl) return;
    const observed = new WeakSet<Element>();
    const update = () => {
      stickyHeaderScrollEl
        .querySelectorAll('table, thead th')
        .forEach((element) => {
          if (observed.has(element)) return;
          observed.add(element);
          observer.observe(element);
        });
      const next = measureWidths(stickyHeaderScrollEl);
      if (dataTableScrollEl) syncDataTableColumns(dataTableScrollEl, next);
      if (isResizingRef.current && hasRows) return;
      setColumnWidths((prev) => keepIfSame(prev, next));
    };
    const observer = new ResizeObserver(update);
    observer.observe(stickyHeaderScrollEl);
    update();
    return () => observer.disconnect();
  }, [
    dataTableScrollEl,
    stickyHeaderScrollEl,
    widthVersion,
    headerColumns,
    measureWidths,
    hasRows,
  ]);

  const [bodyState, setBodyState] = useState({ listKey, isHeld, key: 0 });
  if (bodyState.listKey !== listKey || bodyState.isHeld !== isHeld) {
    const hasLoadedNewList = bodyState.isHeld && bodyState.listKey !== listKey;
    setBodyState({
      listKey,
      isHeld,
      key: hasLoadedNewList ? bodyState.key + 1 : bodyState.key,
    });
  }

  useLayoutEffect(() => {
    if (!stickyHeaderScrollEl || !dataTableScrollEl) return;
    if (shownListKey.current === listKey) return;
    shownListKey.current = listKey;
    const hiddenHeight =
      stickyHeaderScrollEl.getBoundingClientRect().bottom -
      dataTableScrollEl.getBoundingClientRect().top -
      bodyHeadingHeight;
    if (hiddenHeight > 0) {
      window.scrollBy({ top: -hiddenHeight, behavior: 'instant' });
    }
  }, [
    listKey,
    shownListKey,
    stickyHeaderScrollEl,
    dataTableScrollEl,
    bodyHeadingHeight,
  ]);

  const resizeStartWidths = useRef<Map<Key, number>>(new Map());

  const handleResizeStart = useCallback((widths: Map<Key, number | string>) => {
    isResizingRef.current = true;
    resizeStartWidths.current = toNumericWidths(widths);
  }, []);

  const handleResizeEnd = useCallback(
    (widths: Map<Key, number | string>) => {
      isResizingRef.current = false;
      if (stickyHeaderScrollEl) {
        const next = measureWidths(stickyHeaderScrollEl);
        setColumnWidths((prev) => keepIfSame(prev, next));
      }
      const resizedWidths: ColumnWidths = new Map();
      toNumericWidths(widths).forEach((size, key) => {
        const columnId = fromColumnKey(key);
        const column = columns.find(({ id }) => id === columnId);
        if (
          column &&
          column.width === undefined &&
          resizeStartWidths.current.get(key) !== size
        ) {
          resizedWidths.set(column.id, size);
        }
      });
      if (resizedWidths.size > 0) {
        setSavedWidths((previous) => new Map([...previous, ...resizedWidths]));
        if (columnWidthsStorageKey)
          saveColumnWidths(columnWidthsStorageKey, resizedWidths);
      }
    },
    [columns, columnWidthsStorageKey, stickyHeaderScrollEl, measureWidths],
  );

  const selectableItems = useMemo(() => {
    const disabled = new Set<Key>(disabledKeys ?? []);
    return disabled.size
      ? items.filter((item) => !disabled.has(item.id))
      : items;
  }, [disabledKeys, items]);

  const handleSelectionChange = useCallback(
    (keys: 'all' | Set<Key>) => {
      if (!onSelectionChange) return;
      if (keys === 'all') {
        onSelectionChange(new Set(selectableItems.map((item) => item.id)));
      } else {
        onSelectionChange(keys);
      }
    },
    [onSelectionChange, selectableItems],
  );

  const handleSortChange = useCallback(
    (descriptor: SortDescriptor) => {
      const columnId = fromColumnKey(descriptor.column);
      const column = columns.find(({ id }) => id === columnId);
      if (!column || !onSortChange) return;
      onSortChange(
        getNextSortDescriptor(
          sortDescriptor,
          columnId,
          column.preferredSortDirection,
          column.sortDirections,
        ),
      );
    },
    [columns, onSortChange, sortDescriptor],
  );

  const stickyHeaderSortDescriptor = useMemo(
    () =>
      sortDescriptor && {
        ...sortDescriptor,
        column: columnKey(sortDescriptor.column),
      },
    [sortDescriptor],
  );

  const stickyHeaderItems = useMemo(() => items.slice(0, 2), [items]);

  const stickyHeaderSelectedKeys = useMemo(() => {
    if (selectedKeys === 'all') return 'all';
    if (!selectedKeys || !selectableItems.length) return selectedKeys;
    const set =
      selectedKeys instanceof Set
        ? (selectedKeys as Set<Key>)
        : new Set<Key>(selectedKeys as Iterable<Key>);
    if (!set.size) return new Set<Key>();
    let selected = false;
    let unselected = false;
    for (const item of selectableItems) {
      if (set.has(item.id)) selected = true;
      else unselected = true;
      if (selected && unselected) break;
    }
    if (!unselected) return 'all';
    if (!selected) return new Set<Key>();
    const firstStickyItem = stickyHeaderItems[0];
    return firstStickyItem
      ? new Set<Key>([firstStickyItem.id])
      : new Set<Key>();
  }, [selectedKeys, selectableItems, stickyHeaderItems]);

  const dataTableColumns = useMemo<PanelTableColumn[]>(
    () => [
      ...columns,
      {
        id: RIGHT_SPACER_ID,
        name: '',
        width: rightSpacerWidth,
        hideLabel: true,
      },
    ],
    [columns, rightSpacerWidth],
  );

  const leadingColumn = (
    <AriaColumn
      id={columnKey(LEFT_SPACER_ID)}
      width={SPACER_WIDTH}
      minWidth={SPACER_WIDTH}
      className="p-0"
    />
  );

  const openRowKeys = useMemo(() => new Set(expandedKeys), [expandedKeys]);
  const renderBodyRow = useCallback(
    (item: T) => (
      <Row
        id={item.id}
        columns={dataTableColumns}
        dependencies={[...(rowDependencies ?? []), dataTableColumns]}
        className={
          typeof rowClassName === 'function' ? rowClassName(item) : rowClassName
        }
        dataAttributes={rowDataAttributes?.(item)}
        hasLeadingCell
        hasChildItems={canExpandRow?.(item)}
        childRows={
          !canExpandRow || (openRowKeys.has(item.id) && canExpandRow(item))
            ? renderChildRows?.(item, dataTableColumns)
            : undefined
        }
      >
        {(col) => {
          if (col.id === RIGHT_SPACER_ID) {
            return <Cell key={col.id} className={spacerCellStyles()} />;
          }
          return renderCell(item, col as PanelTableColumn<TColId>);
        }}
      </Row>
    ),
    [
      canExpandRow,
      openRowKeys,
      renderCell,
      renderChildRows,
      rowClassName,
      rowDataAttributes,
      rowDependencies,
      dataTableColumns,
    ],
  );

  const renderColumns = (
    variant: 'stickyHeader' | 'dataTable',
    cols: PanelTableColumn[],
  ) => {
    return cols.map((col) => {
      const allowsResizing =
        variant === 'stickyHeader' && col.width === undefined && !col.hideLabel;
      const savedWidth = allowsResizing ? savedWidths.get(col.id) : undefined;
      const synced = columnWidths.get(columnKey(col.id));
      const isFixed = typeof col.width === 'number';
      const widthProps: Pick<
        AriaColumnProps,
        'width' | 'defaultWidth' | 'minWidth' | 'maxWidth'
      > = isFixed
        ? { width: col.width }
        : variant === 'dataTable' && typeof synced === 'number'
          ? { width: synced, minWidth: col.minWidth, maxWidth: col.maxWidth }
          : {
              defaultWidth: savedWidth ?? col.defaultWidth,
              minWidth: col.minWidth,
              maxWidth: col.maxWidth,
            };

      return (
        <Column
          key={col.id}
          id={columnKey(col.id)}
          isRowHeader={col.isRowHeader}
          numeric={col.numeric}
          allowsSorting={
            variant === 'stickyHeader' &&
            Boolean(onSortChange) &&
            col.allowsSorting
          }
          {...widthProps}
          allowsResizing={allowsResizing}
          className={col.hideLabel ? 'opacity-0' : undefined}
        >
          {col.hideLabel ? (
            <span className="sr-only">{col.name}</span>
          ) : (
            col.name
          )}
        </Column>
      );
    });
  };

  const dataTableSelectionWidth =
    selectionMode && selectionMode !== 'none' ? SELECTION_WIDTH : undefined;
  const dataTableColumnWidths = useMemo(() => {
    const widths = new Map<Key, number>(columnWidths);
    widths.set(columnKey(LEFT_SPACER_ID), SPACER_WIDTH);
    widths.set(columnKey(RIGHT_SPACER_ID), rightSpacerWidth);
    if (dataTableSelectionWidth && !widths.has(SELECTION_COLUMN_KEY)) {
      widths.set(SELECTION_COLUMN_KEY, dataTableSelectionWidth);
    }
    for (const col of columns) {
      const key = columnKey(col.id);
      if (widths.has(key)) continue;
      widths.set(
        key,
        col.width ??
          (typeof col.defaultWidth === 'number' ? col.defaultWidth : 120),
      );
    }
    return widths;
  }, [columnWidths, columns, dataTableSelectionWidth, rightSpacerWidth]);
  const dataTableWidth = useMemo(() => {
    let total = 0;
    for (const width of dataTableColumnWidths.values()) total += width;
    return total;
  }, [dataTableColumnWidths]);
  const skeletonStyle = useMemo(() => {
    if (!isVirtualized) return undefined;
    const height = estimatedRowHeight;
    const barHeight = 12;
    const barY = Math.round((height - barHeight) / 2);
    const shapes: string[] = [];
    let x = SPACER_WIDTH;
    if (dataTableSelectionWidth) {
      shapes.push(
        `<rect x='${x + 10}' y='${Math.round((height - 16) / 2)}' width='16' height='16' rx='4'/>`,
      );
      x += dataTableSelectionWidth;
    }
    for (const col of columns) {
      const width = columnWidths.get(columnKey(col.id)) ?? col.width ?? 120;
      const bar = Math.min(width - 24, Math.round(width * 0.6));
      if (!col.hideLabel && bar >= 12) {
        const barX = x + (col.numeric ? width - 8 - bar : 8);
        shapes.push(
          `<rect x='${barX}' y='${barY}' width='${bar}' height='${barHeight}' rx='6'/>`,
        );
      }
      x += width;
    }
    const total = Math.ceil(x + rightSpacerWidth);
    const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='${total}' height='${height}'><g fill='black'>${shapes.join('')}</g></svg>`;
    return {
      '--panel-table-skeleton': `url("data:image/svg+xml,${encodeURIComponent(svg)}")`,
      '--panel-table-skeleton-size': `${total}px ${height}px`,
    } as CSSProperties;
  }, [
    isVirtualized,
    estimatedRowHeight,
    dataTableSelectionWidth,
    columns,
    columnWidths,
    rightSpacerWidth,
  ]);
  const bodyHeadingStyle = {
    '--panel-table-body-heading-height': `${bodyHeadingHeight}px`,
    '--panel-table-focus-offset': toolbar ? '5.75rem' : '3.25rem',
  } as CSSProperties;

  const dataTable = (
    <AriaTable
      aria-label={ariaLabel}
      key={bodyKey ?? bodyState.key}
      selectionMode={selectionMode}
      selectedKeys={selectedKeys}
      disabledKeys={disabledKeys}
      onSelectionChange={handleSelectionChange}
      onRowAction={onRowAction}
      treeColumn={treeColumn == null ? treeColumn : columnKey(treeColumn)}
      expandedKeys={expandedKeys}
      defaultExpandedKeys={defaultExpandedKeys}
      onExpandedChange={onExpandedChange}
      className={dataTableInner()}
    >
      <TableHeader
        className={dataTableSpacerHeader()}
        selectionColumnWidth={dataTableSelectionWidth}
        leadingColumn={leadingColumn}
      >
        {renderColumns('dataTable', dataTableColumns)}
      </TableHeader>
      <TableBody
        items={items}
        dependencies={[...(bodyDependencies ?? []), dataTableColumns]}
        error={error}
        isLoading={isLoading}
        numOfColumns={dataTableColumns.length}
        loadingColumns={dataTableColumns}
        numOfRows={numOfRows}
        emptyPlaceholder={
          <EmptyStateGhostRowsContext
            value={
              <GhostRows
                offset={SPACER_WIDTH}
                selectionWidth={dataTableSelectionWidth}
                rowHeight={estimatedRowHeight}
                columns={columns.map(({ id, numeric, hideLabel }) => ({
                  width: dataTableColumnWidths.get(columnKey(id)) ?? 0,
                  numeric,
                  hideLabel,
                }))}
              />
            }
          >
            {emptyPlaceholder}
          </EmptyStateGhostRowsContext>
        }
        hasLoadingLeadingCell
        areLoadingRowsHidden={areLoadingRowsHidden}
      >
        {renderBodyRow}
      </TableBody>
    </AriaTable>
  );

  const body = isVirtualized ? (
    <WindowedTable
      columnWidths={dataTableColumnWidths}
      totalWidth={dataTableWidth}
      estimatedRowHeight={estimatedRowHeight}
      headingHeight={bodyHeadingHeight}
      skeletonStyle={skeletonStyle}
    >
      {treeColumn != null || renderChildRows || isLoading ? (
        dataTable
      ) : (
        <FlatTable
          key={bodyKey ?? bodyState.key}
          aria-label={ariaLabel}
          items={items}
          columns={columns}
          selectionMode={selectionMode}
          selectedKeys={selectedKeys}
          disabledKeys={disabledKeys}
          onSelectionChange={handleSelectionChange}
          onRowAction={onRowAction}
          rowClassName={rowClassName}
          rowDataAttributes={rowDataAttributes}
          canRecycleRow={canRecycleRow}
          getRowHeaderText={getRowHeaderText}
          renderCell={renderCell}
          dependencies={[
            ...(bodyDependencies ?? []),
            ...(rowDependencies ?? []),
            error,
          ]}
          className={dataTableInner()}
          headerClassName={dataTableSpacerHeader()}
        />
      )}
    </WindowedTable>
  ) : (
    dataTable
  );

  return (
    <>
      <div className={stickyHeaderWrapper()}>
        <div aria-hidden className={stickyHeaderBackdrop()} />
        <ScrollEdgeButtons
          scrollElement={scrollEdgesElement}
          contentKey={columnWidths}
          className={stickyHeaderContent()}
        >
          <div ref={setStickyHeaderScrollEl} className={stickyHeaderScroll()}>
            <ResizableTableContainer
              key={widthVersion}
              onResizeStart={handleResizeStart}
              onResizeEnd={handleResizeEnd}
            >
              <CollectionRendererContext.Provider value={stickyHeaderRenderer}>
                <AriaTable
                  aria-label={ariaLabel ? `${ariaLabel} columns` : undefined}
                  selectionMode={selectionMode}
                  selectedKeys={stickyHeaderSelectedKeys}
                  onSelectionChange={handleSelectionChange}
                  sortDescriptor={stickyHeaderSortDescriptor}
                  onSortChange={handleSortChange}
                  className={stickyHeaderTable()}
                >
                  <TableHeader className={stickyHeaderInner()}>
                    {renderColumns('stickyHeader', headerColumns)}
                  </TableHeader>
                  <AriaTableBody
                    {...tableBodyKeyProps}
                    items={stickyHeaderItems}
                    dependencies={[headerColumns]}
                  >
                    {(row) => (
                      <Row
                        id={row.id}
                        columns={headerColumns}
                        dependencies={[headerColumns]}
                        className="hidden"
                      >
                        {(col) => <Cell key={col.id} />}
                      </Row>
                    )}
                  </AriaTableBody>
                </AriaTable>
              </CollectionRendererContext.Provider>
            </ResizableTableContainer>
          </div>
        </ScrollEdgeButtons>
        {settingsWidth > 0 && (
          <div
            className="relative flex shrink-0 justify-center"
            style={{ width: settingsWidth }}
          >
            {controls}
          </div>
        )}
      </div>
      {toolbar && (
        <div
          className={stickyToolbarWrapper({
            className: toolbarWrapperClassName,
          })}
        >
          <AriaToolbar
            aria-label={ariaLabel ? `${ariaLabel} tools` : 'Table tools'}
            className={stickyToolbar({ className: toolbarClassName })}
          >
            {toolbar}
          </AriaToolbar>
        </div>
      )}
      <div className={aroundBody()} inert={isHeld}>
        {caption}
      </div>
      <ScrollEdgeFades
        scrollElement={scrollEdgesElement}
        contentKey={columnWidths}
      >
        <div
          ref={setDataTableScrollEl}
          data-panel-table-body-scroll
          inert={isHeld}
          onClickCapture={captureModifier}
          onPointerDownCapture={captureModifier}
          onKeyDownCapture={captureModifier}
          style={bodyHeadingStyle}
          className={dataTableScroll({ className: bodyContainerClassName })}
        >
          {isVirtualized ? (
            body
          ) : (
            <ResizableTableContainer>{body}</ResizableTableContainer>
          )}
        </div>
      </ScrollEdgeFades>
      <div className={aroundBody()} inert={isHeld}>
        {!(isLoading && areLoadingRowsHidden) && footer}
      </div>
    </>
  );
}
