import {
  isValidElement,
  useContext,
  useState,
  useMemo,
  useRef,
  type ReactNode,
} from 'react';
import { FocusScope, useTable } from 'react-aria';
import { useTableState } from 'react-stately';
import {
  CollectionRendererContext,
  TableStateContext,
  type TableProps,
} from 'react-aria-components';
import type { PanelTableProps } from '../PanelTable';
import { Cell, rowStyles, spacerCellStyles } from '../Row';
import {
  HeaderCells,
  WindowedRows,
  WindowedTableContext,
} from '../WindowedTable';
import { columnKey, SELECTION_COLUMN_KEY } from '../keys';
import { LEFT_SPACER_ID, RIGHT_SPACER_ID } from '../columnSync';
import { createFlatCollection } from './flatCollection';
import type { FlatBody } from './FlatRow';

interface FlatTableProps<
  T extends { id: string },
  C extends string,
> extends Pick<
  PanelTableProps<T, C>,
  | 'items'
  | 'columns'
  | 'rowClassName'
  | 'rowDataAttributes'
  | 'canRecycleRow'
  | 'getRowHeaderText'
  | 'renderCell'
  | 'selectionMode'
  | 'selectedKeys'
  | 'disabledKeys'
  | 'onRowAction'
  | 'aria-label'
> {
  onSelectionChange: TableProps['onSelectionChange'];
  className: string;
  headerClassName: string;
  dependencies: unknown[];
}

function textValue(value: ReactNode) {
  return typeof value === 'string' || typeof value === 'number'
    ? String(value)
    : '';
}

export function FlatTable<T extends { id: string }, C extends string>(
  props: FlatTableProps<T, C>,
) {
  const { items, columns, dependencies } = props;
  const [cached, setCached] = useState(props);
  const same =
    cached.items === items &&
    cached.columns === columns &&
    cached.dependencies.length === dependencies.length &&
    dependencies.every((dependency, index) =>
      Object.is(dependency, cached.dependencies[index]),
    );
  if (!same) setCached(props);
  const { rowClassName, rowDataAttributes, renderCell } = same ? cached : props;
  const {
    className,
    headerClassName,
    canRecycleRow,
    getRowHeaderText,
    selectionMode,
    selectedKeys,
    disabledKeys,
    onSelectionChange,
    onRowAction,
    'aria-label': label,
  } = props;
  const { totalWidth, headingHeight } = useContext(WindowedTableContext);
  const { layoutDelegate } = useContext(CollectionRendererContext);
  const ref = useRef<HTMLDivElement>(null);
  const hasSelection = !!selectionMode && selectionMode !== 'none';
  const first = hasSelection ? 2 : 1;
  const collection = useMemo(
    () =>
      createFlatCollection(
        items,
        [
          { key: columnKey(LEFT_SPACER_ID) },
          ...(hasSelection ? [{ key: SELECTION_COLUMN_KEY }] : []),
          ...columns.map(({ id, name, isRowHeader }) => ({
            key: columnKey(id),
            textValue: textValue(name),
            isRowHeader,
          })),
          { key: columnKey(RIGHT_SPACER_ID) },
        ],
        (item, index) => {
          const col = columns[index - first];
          if (!col) return '';
          if (col.isRowHeader && getRowHeaderText)
            return getRowHeaderText(item, col);
          const element = renderCell(item, col);
          return isValidElement<{ children?: ReactNode }>(element)
            ? textValue(element.props.children)
            : '';
        },
      ),
    [items, columns, first, hasSelection, renderCell, getRowHeaderText],
  );
  const body = useMemo<FlatBody>(
    () => ({
      collection,
      hasSelection,
      selectionMode,
      captureHeaderText: getRowHeaderText
        ? undefined
        : collection.setHeaderText,
      canRecycle: canRecycleRow
        ? (row) => canRecycleRow(row.value as T)
        : undefined,
      rowProps: (row) => {
        const item = row.value as T;
        return {
          ...rowDataAttributes?.(item),
          className: rowStyles({
            className:
              typeof rowClassName === 'function'
                ? rowClassName(item)
                : rowClassName,
          }),
        };
      },
      renderCell: (row, index) => {
        const column = columns[index - first];
        if (!column) return <Cell className={spacerCellStyles()} />;
        return renderCell(row.value as T, column);
      },
    }),
    [
      collection,
      hasSelection,
      selectionMode,
      rowDataAttributes,
      canRecycleRow,
      getRowHeaderText,
      rowClassName,
      columns,
      first,
      renderCell,
    ],
  );
  const state = useTableState({
    collection,
    selectionMode,
    selectedKeys,
    disabledKeys,
    disabledBehavior: 'all',
    onSelectionChange,
  });
  const { gridProps } = useTable(
    {
      'aria-label': label,
      layoutDelegate,
      isVirtualized: true,
      onRowAction,
    },
    state,
    ref,
  );
  const focusedKey = state.selectionManager.focusedKey;
  const focusedKeys = useMemo(
    () => (focusedKey == null ? null : new Set([focusedKey])),
    [focusedKey],
  );
  return (
    <TableStateContext value={state}>
      <FocusScope>
        <div {...gridProps} ref={ref} className={className} data-rac="">
          <div
            role="presentation"
            style={{ position: 'relative', width: totalWidth || undefined }}
          >
            <div
              role="presentation"
              style={{ height: headingHeight, overflow: 'hidden' }}
            >
              <div role="rowgroup" className={headerClassName}>
                <div role="row" aria-rowindex={1}>
                  <HeaderCells
                    collection={collection}
                    parent={collection.headerRows[0]!}
                  />
                </div>
              </div>
            </div>
            <div role="rowgroup" className="react-aria-TableBody">
              <WindowedRows
                collection={collection}
                parent={collection.body}
                flat={body}
                focusedKeys={focusedKeys}
              />
            </div>
          </div>
        </div>
      </FocusScope>
    </TableStateContext>
  );
}
