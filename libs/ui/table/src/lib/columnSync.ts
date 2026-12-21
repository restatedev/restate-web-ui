import type { Key } from 'react-aria-components';
import { columnKey } from './keys';

export const SPACER_WIDTH = 8;
export const LEFT_SPACER_ID = '__panel_table_spacer_left__';
export const RIGHT_SPACER_ID = '__panel_table_spacer_right__';

export function measureColumnWidths(
  stickyHeader: HTMLElement,
  endInset: number,
) {
  const widths = new Map<Key, number>();
  let spare = stickyHeader.clientWidth;
  stickyHeader.querySelectorAll('thead th[data-key]').forEach((th) => {
    const key = th.getAttribute('data-key');
    if (!key) return;
    const width = th.getBoundingClientRect().width;
    widths.set(key, width);
    spare -= width;
  });
  widths.set(columnKey(LEFT_SPACER_ID), SPACER_WIDTH);
  widths.set(
    columnKey(RIGHT_SPACER_ID),
    SPACER_WIDTH + endInset + Math.max(0, spare),
  );
  return widths;
}

export function keepIfSame(prev: Map<Key, number>, next: Map<Key, number>) {
  if (prev.size !== next.size) return next;
  for (const [key, width] of next) {
    if (prev.get(key) !== width) return next;
  }
  return prev;
}

export function syncDataTableColumns(
  dataTable: HTMLElement,
  widths: ReadonlyMap<Key, number>,
) {
  const keysByIndex = new Map<string, string>();
  dataTable
    .querySelectorAll<HTMLElement>('[role=columnheader][data-key]')
    .forEach((columnHeader) => {
      const key = columnHeader.dataset['key'] ?? '';
      const width = widths.get(key);
      if (width === undefined) return;
      columnHeader.style.width = `${width}px`;
      const index = columnHeader.getAttribute('aria-colindex');
      if (index) keysByIndex.set(index, key);
    });
  dataTable
    .querySelectorAll<HTMLElement>(
      ':not([data-static-row]) > [role=row] > [data-panel-table-cell]',
    )
    .forEach((element) => {
      const cell = element.hasAttribute('aria-colindex')
        ? element
        : element.firstElementChild;
      const column = cell?.getAttribute('aria-colindex');
      if (!column) return;
      const first = Number(column);
      const span = Number(element.dataset['columnSpan'] ?? 1);
      let width: number | undefined;
      for (let index = first; index < first + span; index++) {
        const columnWidth = widths.get(keysByIndex.get(String(index)) ?? '');
        if (columnWidth !== undefined) width = (width ?? 0) + columnWidth;
      }
      if (width !== undefined) element.style.width = `${width}px`;
    });
  dataTable
    .querySelectorAll<HTMLElement>(
      ':not([data-static-row]) > [role=row] > [data-panel-table-gap]',
    )
    .forEach((gap) => {
      let width = 0;
      for (
        let index = Number(gap.dataset['firstColumn']);
        index <= Number(gap.dataset['lastColumn']);
        index++
      ) {
        width += widths.get(keysByIndex.get(String(index)) ?? '') ?? 0;
      }
      gap.style.width = `${width}px`;
    });
  let totalWidth = 0;
  for (const width of widths.values()) totalWidth += width;
  const content = dataTable.querySelector<HTMLElement>(
    ':is([role=grid], [role=treegrid]) > [role=presentation]',
  );
  if (content) content.style.width = `${totalWidth}px`;
}
