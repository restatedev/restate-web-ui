import { tv } from '@restate/util-styles';

const WIDTH_SCALES = [1, 0.75, 0.9, 0.65];
const SHAPE_HEIGHT = 20;
const MAX_SHAPE_WIDTH = 160;
const MIN_COLUMN_WIDTH = 40;

const styles = tv({
  slots: {
    root: 'pointer-events-none block mask-b-from-0% fill-none',
    line: 'stroke-(--border-color-default)',
    shape: 'stroke-(--border-color-neutral) [stroke-dasharray:4_3]',
  },
});

export interface GhostRowsProps {
  columns: { width: number; numeric?: boolean; hideLabel?: boolean }[];
  offset: number;
  selectionWidth?: number;
  rowHeight: number;
}

export function GhostRows({
  columns,
  offset,
  selectionWidth = 0,
  rowHeight,
}: GhostRowsProps) {
  const { root, line, shape } = styles();
  const columnEnds: number[] = [];
  for (const { width } of columns) {
    columnEnds.push((columnEnds.at(-1) ?? offset + selectionWidth) + width);
  }

  return (
    <svg
      aria-hidden
      className={root()}
      style={{ width: '100%', height: rowHeight * WIDTH_SCALES.length }}
    >
      {WIDTH_SCALES.map((_, row) => {
        const middle = row * rowHeight + Math.floor(rowHeight / 2);
        const bottom = (row + 1) * rowHeight - 0.5;
        return (
          <g key={row}>
            <line x2="100%" y1={bottom} y2={bottom} className={line()} />
            {selectionWidth > 0 && (
              <rect
                x={offset + 10.5}
                y={middle - 7.5}
                width={15}
                height={15}
                rx={4}
                className={shape()}
              />
            )}
            {columns.map(({ width, numeric, hideLabel }, column) => {
              if (hideLabel || width < MIN_COLUMN_WIDTH) return null;
              const scale = WIDTH_SCALES[(row + column) % WIDTH_SCALES.length]!;
              const shapeWidth = Math.round(
                Math.min(width * 0.8, MAX_SHAPE_WIDTH) * scale,
              );
              const end = columnEnds[column]!;
              return (
                <rect
                  key={column}
                  x={(numeric ? end - 8 - shapeWidth : end - width + 8) + 0.5}
                  y={middle - SHAPE_HEIGHT / 2 + 0.5}
                  width={shapeWidth - 1}
                  height={SHAPE_HEIGHT - 1}
                  rx={6}
                  className={shape()}
                />
              );
            })}
          </g>
        );
      })}
    </svg>
  );
}
