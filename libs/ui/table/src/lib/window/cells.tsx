import { memo } from 'react';
import { Checkbox } from '@restate/ui-form-field';
import type {
  FocusEvent as ReactFocusEvent,
  MouseEvent as ReactMouseEvent,
} from 'react';
import type { Key } from 'react-aria-components';
import { tv } from '@restate/util-styles';

export const FOCUSABLE =
  'a[href],button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex],[contenteditable]';

export interface LightCells {
  focus: (key: Key, event: ReactFocusEvent<HTMLElement>) => void;
  isHeld: (key: Key) => boolean;
  getActiveCell: () => Element | null;
}

export interface ColumnWindow {
  first: number;
  last: number;
  cellsInUse: ReadonlyMap<Key, ReadonlySet<number>>;
}

export function copyRowCollection(cell: HTMLElement | null) {
  const collection =
    cell?.closest<HTMLElement>('[role=row]')?.dataset.collection;
  if (cell && collection) cell.dataset.collection = collection;
}

function isChildInteraction(cell: HTMLElement, target: Element) {
  for (
    let element: Element | null = target;
    element && element !== cell;
    element = element.parentElement
  ) {
    const collection = element.getAttribute('data-collection');
    if (collection !== null) return collection !== cell.dataset.collection;
  }
  return target.matches(FOCUSABLE) && !target.matches('[tabindex="-1"]');
}

export function stopChildInteraction(event: ReactMouseEvent<HTMLElement>) {
  const { target, currentTarget } = event;
  if (
    target instanceof Element &&
    target !== currentTarget &&
    isChildInteraction(currentTarget, target)
  ) {
    event.stopPropagation();
  }
}

const columnGapStyles = tv({ base: 'box-border border-b' });

export function ColumnGap({
  first,
  last,
  width,
}: {
  first: number;
  last: number;
  width: number;
}) {
  return (
    <div
      role="presentation"
      data-panel-table-gap=""
      data-first-column={first + 1}
      data-last-column={last + 1}
      className={columnGapStyles()}
      style={{ flex: 'none', width }}
    />
  );
}

export const StaticSelectionCheckbox = memo(function StaticSelectionCheckbox({
  id,
  labelledBy,
  isSelected,
  isDisabled,
}: {
  id: string;
  labelledBy: string | undefined;
  isSelected: boolean;
  isDisabled: boolean;
}) {
  return (
    <Checkbox
      slot="selection"
      id={id}
      aria-label="Select"
      aria-labelledby={labelledBy}
      isSelected={isSelected}
      isDisabled={isDisabled}
      excludeFromTabOrder
    />
  );
});
