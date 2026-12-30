import { tv } from '@restate/util-styles';
import { getStubRects, STUB_ROWS, type StubColumn } from './stubShape';

const styles = tv({
  slots: {
    root: 'pointer-events-none block mask-b-from-0% fill-none',
    line: 'stroke-(--border-color-default)',
    shape: 'stroke-(--border-color-neutral) [stroke-dasharray:4_3]',
  },
});

export interface GhostRowsProps {
  columns: StubColumn[];
  offset: number;
  selectionWidth?: number;
  rowHeight: number;
}

export function GhostRows(props: GhostRowsProps) {
  const { root, line, shape } = styles();
  const { rowHeight } = props;

  return (
    <svg
      aria-hidden
      className={root()}
      style={{ width: '100%', height: rowHeight * STUB_ROWS }}
    >
      {Array.from({ length: STUB_ROWS }).map((_, row) => {
        const bottom = (row + 1) * rowHeight - 0.5;
        return (
          <line
            key={row}
            x2="100%"
            y1={bottom}
            y2={bottom}
            className={line()}
          />
        );
      })}
      {getStubRects(props).map(({ x, y, width, height, rx }) => (
        <rect
          key={`${x}-${y}`}
          x={x + 0.5}
          y={y + 0.5}
          width={width - 1}
          height={height - 1}
          rx={rx}
          className={shape()}
        />
      ))}
    </svg>
  );
}
