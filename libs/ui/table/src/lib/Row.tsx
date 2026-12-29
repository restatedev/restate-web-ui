import { focusRing } from '@restate/ui-focus';
import { tv } from '@restate/util-styles';
import {
  Cell as AriaCell,
  Row as AriaRow,
  Button,
  CellProps as AriaCellProps,
  Collection,
  RowProps as AriaRowProps,
  TableStateContext,
  useTableOptions,
} from 'react-aria-components';
import { Checkbox } from '@restate/ui-form-field';
import { PropsWithChildren, ReactNode, Ref, useContext, useRef } from 'react';
import type { Key } from 'react-aria-components';
import { internalCellKey } from './keys';
import {
  FlatCellContext,
  getFlatCellProps,
  WindowedCellsContext,
} from './window/WindowedCellsContext';

export const selectionCellStyles = tv({ base: 'items-start pt-2.5' });

export const spacerCellStyles = tv({ base: 'p-0 last:pr-0' });

export const rowStyles = tv({
  extend: focusRing,
  base: 'group/row relative transform cursor-default text-sm text-primary -outline-offset-2 [content-visibility:auto] hover:bg-muted disabled:text-faint selected:bg-accent-subtle selected:hover:bg-accent-muted',
});

export type RowDataAttributes = { [key: `data-${string}`]: string };

interface RowProps<T extends object> extends Pick<
  AriaRowProps<T>,
  | 'id'
  | 'columns'
  | 'children'
  | 'dependencies'
  | 'hasChildItems'
  | 'isDisabled'
> {
  className?: string;
  dataAttributes?: RowDataAttributes;
  ref?: Ref<HTMLTableRowElement>;
  hasLeadingCell?: boolean;
  childRows?: ReactNode;
}

export function SelectionCheckbox({ rowKey }: { rowKey?: Key }) {
  const state = useContext(TableStateContext);
  const shiftKeyRef = useRef(false);

  return (
    <Checkbox
      slot="selection"
      onPressStart={(e) => {
        shiftKeyRef.current = e.shiftKey;
      }}
      onChange={() => {
        if (shiftKeyRef.current && state && rowKey != null) {
          state.selectionManager.toggleSelection(rowKey);
          state.selectionManager.extendSelection(rowKey);
        }
        shiftKeyRef.current = false;
      }}
    />
  );
}

export function Row<T extends { id?: string }>({
  id,
  columns,
  children,
  className,
  ref,
  hasLeadingCell,
  childRows,
  dataAttributes,
  ...otherProps
}: RowProps<T>) {
  const { selectionBehavior, allowsDragging } = useTableOptions();

  return (
    <AriaRow
      ref={ref}
      id={id}
      {...otherProps}
      {...{ hasChildRows: otherProps.hasChildItems }}
      {...dataAttributes}
      className={rowStyles({ className })}
    >
      {hasLeadingCell && (
        <Cell
          id={internalCellKey(id, 'leading')}
          className={spacerCellStyles()}
        />
      )}
      {allowsDragging && (
        <Cell id={internalCellKey(id, 'drag')}>
          <Button slot="drag">≡</Button>
        </Cell>
      )}
      {selectionBehavior === 'toggle' && (
        <Cell
          id={internalCellKey(id, 'selection')}
          align="baseline"
          className={selectionCellStyles()}
        >
          <SelectionCheckbox rowKey={id} />
        </Cell>
      )}
      <Collection items={columns}>{children}</Collection>
      {childRows}
    </AriaRow>
  );
}

const cellStyles = tv({
  extend: focusRing,
  base: [
    'content-center truncate border-b py-2 pl-2 align-middle text-xs font-medium text-tertiary -outline-offset-2 [--selected-border:var(--border-color-accent)] group-selected/row:border-[--selected-border] focus-visible:outline-2 [&.align-baseline]:content-start [&.align-bottom]:content-end [&.align-top]:content-start',
    '[--chip-border-base:var(--background-color-raised)] [--chip-border-shadow:none] [--chip-height-sm:1.375rem]',
  ],
  variants: {
    align: {
      middle: '',
      top: 'align-top',
      bottom: 'align-bottom',
      baseline: 'align-baseline',
    },
    overflow: {
      hidden: '',
      visible: 'overflow-visible',
    },
    numeric: {
      true: 'pr-2 text-right tabular-nums',
    },
    isWindowed: {
      true: 'in-[[data-before-selected]]:border-(--selected-border)',
      false:
        'in-[:has(+[data-selected])]:border-(--selected-border) [:last-child>&]:border-b-0',
    },
  },
  defaultVariants: {
    isWindowed: false,
  },
});

export type CellAlign = 'middle' | 'top' | 'bottom' | 'baseline';
export type CellOverflow = 'hidden' | 'visible';

export interface CellProps extends Pick<AriaCellProps, 'id' | 'colSpan'> {
  align?: CellAlign;
  overflow?: CellOverflow;
  numeric?: boolean;
  className?: string;
}

export function Cell({
  align,
  overflow,
  numeric,
  className,
  ...props
}: PropsWithChildren<CellProps>) {
  const isWindowed = useContext(WindowedCellsContext);
  const flat = useContext(FlatCellContext);
  const classes = cellStyles({
    align,
    overflow,
    numeric,
    isWindowed,
    className,
  });
  if (flat) {
    const attrs = getFlatCellProps(flat, props.children);
    return (
      <div {...attrs} className={classes} data-rac="" data-level={1}>
        <FlatCellContext value={null}>{props.children}</FlatCellContext>
      </div>
    );
  }
  return <AriaCell {...props} className={classes} />;
}
