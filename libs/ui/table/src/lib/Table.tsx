import { focusRing } from '@restate/ui-focus';
import { tv } from '@restate/util-styles';
import {
  Column as AriaColumn,
  Table as AriaTable,
  TableHeader as AriaTableHeader,
  Collection,
  ColumnProps as AriaColumnProps,
  ColumnResizer,
  Group,
  ResizableTableContainer,
  TableBodyProps as AriaTableBodyProps,
  TableHeaderProps as AriaTableHeaderProps,
  TableProps as AriaTableProps,
  composeRenderProps,
  useTableOptions,
  TableBody as AriaTableBody,
} from 'react-aria-components';
import { Icon, IconName } from '@restate/ui-icons';
import { Checkbox } from '@restate/ui-form-field';
import { memo, PropsWithChildren, ReactNode } from 'react';
import { TableError, LoadingRows, type LoadingRowsProps } from './Placeholder';
import { TruncateWithTooltip } from '@restate/ui-tooltip';
import {
  DRAG_COLUMN_KEY,
  SELECTION_COLUMN_KEY,
  tableBodyKeyProps,
  tableHeaderKeyProps,
} from './keys';

interface TableProps extends Pick<
  AriaTableProps,
  | 'selectionMode'
  | 'aria-label'
  | 'sortDescriptor'
  | 'onSortChange'
  | 'onSelectionChange'
  | 'selectedKeys'
  | 'onRowAction'
> {
  className?: string;
}

const tableStyles = tv({
  base: 'overflow-hidden rounded-xl border bg-linear-to-b from-(--sheen-muted) to-subtle shadow-xs shadow-default/5 [&:has([data-table-empty=true])]:bg-subtle/50 [&:has([data-table-empty=true])]:shadow-none',
});
export function Table({ className, ...props }: PropsWithChildren<TableProps>) {
  return (
    <div className={tableStyles({ className })}>
      <div className="relative [scrollbar-width:thin] overflow-x-auto overflow-y-hidden">
        <ResizableTableContainer>
          <AriaTable
            {...props}
            className="border-collapse border-spacing-0 rounded-xl bg-subtle"
          />
        </ResizableTableContainer>
      </div>
    </div>
  );
}

const columnGroupStyles = tv({
  extend: focusRing,
  base: 'flex h-5 flex-1 items-center gap-1 overflow-hidden',
  variants: {
    numeric: {
      true: 'justify-end pr-2',
    },
  },
});

const sortArrowStyles = tv({
  base: '-my-0.5 h-2.5 w-2.5 transition-colors',
  variants: {
    isActive: {
      true: 'text-secondary forced-colors:text-[ButtonText]',
      false: 'text-subtle forced-colors:text-[GrayText]',
    },
  },
});

const resizerStyles = tv({
  extend: focusRing,
  base: [
    'resizer absolute right-0 flex h-7 w-4.25 cursor-col-resize items-center justify-center rounded-sm -outline-offset-2',
    'after:pointer-events-none after:h-3 after:w-px after:rounded-full after:bg-neutral/45',
    'hover:after:h-4 hover:after:bg-neutral focus-visible:after:h-4 focus-visible:after:bg-neutral',
    'resizing:after:h-5 resizing:after:w-0.5 resizing:after:bg-accent',
  ],
});

const columnStyles = tv({
  base: 'py-2 text-sm font-semibold text-secondary focus-within:z-20 [&:hover]:z-20 [&:last-child_.resizer]:w-2.5 [&:not(:last-child)_.resizer]:translate-x-[10px]',
  variants: {
    numeric: {
      true: 'text-right',
      false: 'pl-2 text-start last:pr-2 [&:last-child_.resizer]:-right-2',
    },
    allowsSorting: {
      true: 'cursor-pointer',
      false: 'cursor-default',
    },
  },
});

interface ColumnProps extends Pick<
  AriaColumnProps,
  | 'id'
  | 'allowsSorting'
  | 'isRowHeader'
  | 'width'
  | 'maxWidth'
  | 'minWidth'
  | 'defaultWidth'
> {
  className?: string;
  allowsResizing?: boolean;
  numeric?: boolean;
}

const ColumnLabel = memo(function ColumnLabel({
  children,
  numeric,
  allowsSorting,
  sortDirection,
}: PropsWithChildren<{
  numeric: boolean;
  allowsSorting?: boolean;
  sortDirection?: 'ascending' | 'descending';
}>) {
  return (
    <Group
      role="presentation"
      tabIndex={-1}
      className={({ isFocusVisible }) =>
        columnGroupStyles({ isFocusVisible, numeric })
      }
    >
      <TruncateWithTooltip hideCopy>{children}</TruncateWithTooltip>
      {allowsSorting && (
        <span
          aria-hidden
          className="flex h-4 w-3 shrink-0 flex-col items-center justify-center -space-y-1"
        >
          <Icon
            name={IconName.ChevronUp}
            className={sortArrowStyles({
              isActive: sortDirection === 'ascending',
            })}
          />
          <Icon
            name={IconName.ChevronDown}
            className={sortArrowStyles({
              isActive: sortDirection === 'descending',
            })}
          />
        </span>
      )}
    </Group>
  );
});

export function Column({
  className,
  allowsResizing = true,
  numeric = false,
  ...props
}: PropsWithChildren<ColumnProps>) {
  return (
    <AriaColumn
      minWidth={0}
      {...props}
      className={({ allowsSorting }) =>
        columnStyles({ allowsSorting, numeric, className })
      }
    >
      {composeRenderProps(
        props.children,
        (children, { allowsSorting, sortDirection }) => (
          <div className="relative flex items-center">
            <ColumnLabel
              numeric={numeric}
              allowsSorting={allowsSorting}
              sortDirection={sortDirection}
            >
              {children}
            </ColumnLabel>
            {allowsResizing && !props.width && (
              <ColumnResizer className={resizerStyles()} />
            )}
          </div>
        ),
      )}
    </AriaColumn>
  );
}

const tableHeaderStyles = tv({
  base: 'sticky top-0 z-10 bg-muted/80 drop-shadow-[0px_1px_0px_--theme(--box-shadow-color-default/10%)] backdrop-blur-xl backdrop-saturate-200 [box-shadow2:0_1px_0px_0px_--theme(--box-shadow-color-default/10%)] supports-[-moz-appearance:none]:bg-muted',
});

interface TableHeaderProps<T extends object> extends Pick<
  AriaTableHeaderProps<T>,
  'columns' | 'children' | 'dependencies'
> {
  className?: string;
  selectionColumnWidth?: number;
  leadingColumn?: ReactNode;
}

export function TableHeader<T extends object>({
  className,
  selectionColumnWidth = 36,
  leadingColumn,
  ...props
}: TableHeaderProps<T>) {
  const { selectionBehavior, selectionMode, allowsDragging } =
    useTableOptions();

  return (
    <AriaTableHeader
      {...props}
      {...tableHeaderKeyProps}
      className={tableHeaderStyles({ className })}
    >
      {leadingColumn}
      {/* Add extra columns for drag and drop and selection. */}
      {allowsDragging && <Column id={DRAG_COLUMN_KEY} />}
      {selectionBehavior === 'toggle' && (
        <AriaColumn
          id={SELECTION_COLUMN_KEY}
          width={selectionColumnWidth}
          minWidth={selectionColumnWidth}
          className="cursor-default p-2 text-start text-sm font-semibold"
        >
          {selectionMode === 'multiple' && <Checkbox slot="selection" />}
        </AriaColumn>
      )}
      <Collection items={props.columns}>{props.children}</Collection>
    </AriaTableHeader>
  );
}

interface TableBodyProps<T extends object>
  extends
    Pick<AriaTableBodyProps<T>, 'items' | 'children' | 'dependencies'>,
    LoadingRowsProps {
  className?: string;
  isLoading?: boolean;
  error?: Error | null;
  emptyPlaceholder?: ReactNode;
}

export function TableBody<T extends object>({
  isLoading,
  error,
  children,
  dependencies = [],
  numOfColumns,
  loadingColumns,
  emptyPlaceholder,
  numOfRows,
  hasLoadingLeadingCell,
  areLoadingRowsHidden,
  ...props
}: TableBodyProps<T>) {
  return (
    <AriaTableBody
      {...props}
      {...tableBodyKeyProps}
      dependencies={[...dependencies, error, isLoading, areLoadingRowsHidden]}
      renderEmptyState={() => {
        return (
          <div
            data-table-empty="true"
            className="*:sticky *:left-0 *:w-(--panel-table-viewport-width,100%)"
          >
            {error ? <TableError error={error} /> : emptyPlaceholder}
          </div>
        );
      }}
    >
      {isLoading ? (
        <LoadingRows
          numOfColumns={numOfColumns}
          loadingColumns={loadingColumns}
          numOfRows={numOfRows}
          hasLoadingLeadingCell={hasLoadingLeadingCell}
          areLoadingRowsHidden={areLoadingRowsHidden}
        />
      ) : (
        children
      )}
    </AriaTableBody>
  );
}
