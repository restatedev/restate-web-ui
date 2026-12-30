const SHARES = [0.7, 0.5, 0.65, 0.55];
const MAX_CONTENT_WIDTH = 400;
const CELL_PADDING = 8;
const CHECKBOX_SIZE = 20;

export const STUB_ROWS = SHARES.length;
export const STUB_HEIGHT = 16;
export const STUB_RADIUS = 5;

export interface StubColumn {
  width: number;
  numeric?: boolean;
  hideLabel?: boolean;
}

function getShare(row: number, column: number) {
  return SHARES[(row + column) % SHARES.length]!;
}

export function getStubCssWidth(row: number, column: number) {
  return `calc(min(100%, ${MAX_CONTENT_WIDTH}px) * ${getShare(row, column)})`;
}

export function getStubRects({
  columns,
  offset,
  selectionWidth = 0,
  rowHeight,
}: {
  columns: StubColumn[];
  offset: number;
  selectionWidth?: number;
  rowHeight: number;
}) {
  return Array.from({ length: STUB_ROWS }).flatMap((_, row) => {
    const middle = row * rowHeight + Math.floor(rowHeight / 2);
    const rects = [];
    if (selectionWidth) {
      rects.push({
        x: offset + CELL_PADDING,
        y: middle - CHECKBOX_SIZE / 2,
        width: CHECKBOX_SIZE,
        height: CHECKBOX_SIZE,
        rx: 6,
      });
    }
    let start = offset + selectionWidth;
    for (const [index, column] of columns.entries()) {
      const contentWidth = column.width - 2 * CELL_PADDING;
      const width = Math.round(
        Math.min(contentWidth, MAX_CONTENT_WIDTH) * getShare(row, index),
      );
      if (!column.hideLabel && width >= STUB_HEIGHT) {
        rects.push({
          x: start + CELL_PADDING + (column.numeric ? contentWidth - width : 0),
          y: middle - STUB_HEIGHT / 2,
          width,
          height: STUB_HEIGHT,
          rx: STUB_RADIUS,
        });
      }
      start += column.width;
    }
    return rects;
  });
}
