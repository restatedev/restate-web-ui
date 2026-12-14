import { memo, useContext, useId, useRef, type ReactNode } from 'react';
import {
  mergeProps,
  useFocusRing,
  useHover,
  useTableCell,
  useTableRow,
  useTableSelectionCheckbox,
} from 'react-aria';
import {
  CheckboxContext,
  CollectionRendererContext,
  DEFAULT_SLOT,
  DefaultCollectionRenderer,
  TableStateContext,
  type Key,
} from 'react-aria-components';
import {
  Cell,
  SelectionCheckbox,
  selectionCellStyles,
  type RowDataAttributes,
} from '../Row';
import { SELECTION_COLUMN_KEY } from '../keys';
import type { FlatCollection, GridNode } from './flatCollection';
import { FlatCellContext } from './WindowedCellsContext';
import {
  ColumnGap,
  StaticSelectionCheckbox,
  copyRowCollection,
  stopChildInteraction,
  type ColumnWindow,
  type LightCells,
} from './cells';

export interface FlatBody {
  collection: FlatCollection;
  captureHeaderText?: FlatCollection['setHeaderText'];
  canRecycle?: (row: GridNode) => boolean;
  hasSelection: boolean;
  selectionMode?: 'none' | 'single' | 'multiple';
  rowProps: (row: GridNode) => RowDataAttributes & { className: string };
  renderCell: (row: GridNode, index: number) => ReactNode;
}

export function getFlatLayout(
  columnWindow: ColumnWindow,
  offsets: readonly number[],
  rowHeaders: ReadonlySet<number>,
  hasSelection: boolean,
) {
  const visible = new Set(rowHeaders);
  if (hasSelection) visible.add(1);
  const last = Math.min(columnWindow.last, offsets.length - 2);
  for (let i = columnWindow.first; i <= last; i++) visible.add(i);
  return {
    indexes: Array.from(visible).sort((a, b) => a - b),
    rowHeaders,
    offsets,
    cellsInUse: columnWindow.cellsInUse,
  };
}

interface FlatRowProps {
  body: FlatBody;
  row: GridNode;
  layout: ReturnType<typeof getFlatLayout>;
  lightCells: LightCells;
  live: boolean;
  selected: boolean;
  disabled: boolean;
}

function LiveCell({
  node,
  width,
  captureHeaderText,
  children,
}: {
  node: GridNode;
  width: number;
  captureHeaderText?: (value: string) => void;
  children: ReactNode;
}) {
  const state = useContext(TableStateContext)!;
  const ref = useRef<HTMLDivElement>(null);
  const { gridCellProps, isPressed } = useTableCell(
    { node, isVirtualized: true },
    state,
    ref,
  );
  const { focusProps, isFocusVisible, isFocused } = useFocusRing();
  const attrs = {
    ...mergeProps(gridCellProps, focusProps),
    ref,
    'data-panel-table-cell': '',
    style: { flex: 'none', width },
    'data-column-index': node.index,
    'data-focused': isFocused || undefined,
    'data-focus-visible': isFocusVisible || undefined,
    'data-pressed': isPressed || undefined,
  };
  return (
    <FlatCellContext value={{ attrs, captureHeaderText }}>
      {children}
    </FlatCellContext>
  );
}

function LiveCheckbox({ rowKey }: { rowKey: Key }) {
  const state = useContext(TableStateContext)!;
  const { checkboxProps } = useTableSelectionCheckbox({ key: rowKey }, state);
  return (
    <CheckboxContext
      value={{ slots: { [DEFAULT_SLOT]: {}, selection: checkboxProps } }}
    >
      <SelectionCheckbox rowKey={rowKey} />
    </CheckboxContext>
  );
}

interface FlatCellProps extends Pick<
  FlatRowProps,
  'body' | 'row' | 'lightCells'
> {
  index: number;
  width: number;
  header: boolean;
  live: boolean;
  interactive: boolean;
  tabStop: boolean;
  id: string;
  labelledBy?: string;
  selected?: boolean;
  disabled?: boolean;
}

const FlatCell = memo(function FlatCell({
  body,
  row,
  index,
  width,
  header,
  live,
  interactive,
  tabStop,
  lightCells,
  id,
  labelledBy,
  selected,
  disabled,
}: FlatCellProps) {
  const cell = live ? body.collection.getCell(row, index) : null;
  const content =
    body.hasSelection && index === 1 ? (
      <Cell align="baseline" className={selectionCellStyles()}>
        {live ? (
          <LiveCheckbox rowKey={row.key} />
        ) : (
          <StaticSelectionCheckbox
            id={id}
            labelledBy={labelledBy}
            isSelected={!!selected}
            isDisabled={!!disabled}
          />
        )}
      </Cell>
    ) : (
      body.renderCell(row, index)
    );
  const captureHeaderText =
    header && body.captureHeaderText
      ? (value: string) => body.captureHeaderText?.(row.index, index, value)
      : undefined;
  const attrs = {
    role: header ? 'rowheader' : 'gridcell',
    id: header ? id : undefined,
    'aria-colindex': index + 1,
    'data-panel-table-cell': '',
    style: { flex: 'none', width },
    'data-column-index': index,
    ...(cell
      ? {
          ref: copyRowCollection,
          'data-light-cell': '',
          'data-key': cell.key,
          tabIndex: tabStop ? 0 : -1,
          onFocus: (event: React.FocusEvent<HTMLDivElement>) =>
            lightCells.focus(cell.key, event),
          onPointerDown: stopChildInteraction,
          onMouseDown: stopChildInteraction,
        }
      : {}),
  };
  return interactive && cell ? (
    <LiveCell node={cell} width={width} captureHeaderText={captureHeaderText}>
      {content}
    </LiveCell>
  ) : (
    <FlatCellContext value={{ attrs, captureHeaderText }}>
      {content}
    </FlatCellContext>
  );
});

function cells(
  { body, row, layout, lightCells, live, selected, disabled }: FlatRowProps,
  id: string,
  focusedKey?: Key | null,
) {
  const { collection } = body;
  const activeCell = live ? lightCells.getActiveCell() : null;
  const activeIndex =
    activeCell?.closest('[role=row]')?.getAttribute('data-key') ===
    String(row.key)
      ? Number(activeCell?.getAttribute('aria-colindex')) - 1
      : -1;
  const focused = focusedKey == null ? null : collection.getItem(focusedKey);
  const focusedIndex = focused?.parentKey === row.key ? focused.index : -1;
  const { rowHeaders, offsets, cellsInUse } = layout;
  const held = cellsInUse.get(row.key);
  let indexes = layout.indexes;
  if (held?.size || focusedIndex >= 0 || activeIndex >= 0) {
    const pinned = new Set(indexes);
    if (focusedIndex >= 0) pinned.add(focusedIndex);
    if (activeIndex >= 0) pinned.add(activeIndex);
    held?.forEach((index) => pinned.add(index));
    indexes = Array.from(pinned).sort((a, b) => a - b);
  }
  const rendered: ReactNode[] = [];
  const headers: string[] = [];
  let next = 0;
  for (const index of indexes) {
    const column = collection.columns[index];
    if (!column) continue;
    const { key } = column;
    const header = rowHeaders.has(index);
    const selection = key === SELECTION_COLUMN_KEY;
    const focused = index === focusedIndex;
    if (index > next) {
      rendered.push(
        <ColumnGap
          key={`gap-${next}`}
          first={next}
          last={index - 1}
          width={offsets[index]! - offsets[next]!}
        />,
      );
    }
    next = index + 1;
    const cellId = id + '-' + index;
    if (header) headers.push(cellId);
    const interactive =
      live &&
      (header ||
        (index === activeIndex
          ? !activeCell?.hasAttribute('data-light-cell')
          : focused && focusedKey != null && !lightCells.isHeld(focusedKey)));
    rendered.push(
      <FlatCell
        key={key}
        row={row}
        body={body}
        width={offsets[index + 1]! - offsets[index]!}
        index={index}
        header={header}
        live={live}
        interactive={interactive}
        tabStop={focused}
        lightCells={lightCells}
        id={cellId}
        labelledBy={
          selection && !live
            ? [cellId, ...Array.from(rowHeaders, (i) => id + '-' + i)].join(' ')
            : undefined
        }
        selected={selection ? selected : undefined}
        disabled={selection ? disabled : undefined}
      />,
    );
  }
  return { rendered, labelledBy: headers.join(' ') || undefined };
}

function LiveRow(props: FlatRowProps) {
  const { row, body } = props;
  const state = useContext(TableStateContext)!;
  const ref = useRef<HTMLDivElement>(null);
  const { rowProps, isPressed, isFocused, allowsSelection, hasAction } =
    useTableRow({ node: row, isVirtualized: true }, state, ref);
  const { focusProps, isFocusVisible } = useFocusRing();
  const { hoverProps, isHovered } = useHover({
    isDisabled: !allowsSelection && !hasAction,
  });
  const {
    focusProps: withinProps,
    isFocused: isFocusWithin,
    isFocusVisible: within,
  } = useFocusRing({
    within: true,
  });
  const { rendered } = cells(props, '', state.selectionManager.focusedKey);
  return (
    <div
      {...body.rowProps(row)}
      {...mergeProps(rowProps, focusProps, withinProps, hoverProps)}
      ref={ref}
      data-rac=""
      data-level={1}
      data-selected={props.selected || undefined}
      data-disabled={props.disabled || undefined}
      data-selection-mode={
        body.hasSelection ? state.selectionManager.selectionMode : undefined
      }
      data-pressed={isPressed || undefined}
      data-focused={isFocused || undefined}
      data-focus-visible={isFocusVisible || undefined}
      data-hovered={isHovered || undefined}
      data-focus-within={isFocusWithin || undefined}
      data-focus-visible-within={within || undefined}
    >
      {rendered}
    </div>
  );
}

export const FlatRow = memo(function FlatRow(props: FlatRowProps) {
  const id = useId();
  const { body, row, live, selected, disabled } = props;
  const { rendered, labelledBy } = live ? {} : cells(props, id);
  return (
    <CollectionRendererContext value={DefaultCollectionRenderer}>
      {live ? (
        <LiveRow {...props} />
      ) : (
        <div
          {...body.rowProps(row)}
          role="row"
          data-rac=""
          data-level={1}
          aria-labelledby={labelledBy}
          aria-rowindex={row.index + 2}
          aria-selected={body.hasSelection ? selected : undefined}
          aria-disabled={disabled || undefined}
          data-selection-mode={
            body.hasSelection ? body.selectionMode : undefined
          }
          data-selected={selected || undefined}
          data-disabled={disabled || undefined}
        >
          {rendered}
        </div>
      )}
    </CollectionRendererContext>
  );
});
