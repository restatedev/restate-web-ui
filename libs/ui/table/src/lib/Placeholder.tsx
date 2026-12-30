import { ErrorBanner } from '@restate/ui-error';
import { Skeleton } from '@restate/ui-loading';
import { tv } from '@restate/util-styles';
import { Cell, Row, type CellProps } from './Row';

const loadingRowStyles = tv({
  variants: {
    isHidden: {
      true: 'invisible',
      false: 'duration-200 animate-in fade-in motion-reduce:animate-none',
    },
  },
});

export interface LoadingRowsProps {
  numOfColumns: number;
  loadingColumns?: readonly Pick<CellProps, 'numeric'>[];
  numOfRows?: number;
  hasLoadingLeadingCell?: boolean;
  areLoadingRowsHidden?: boolean;
}

export function LoadingRows({
  numOfColumns,
  loadingColumns,
  numOfRows = 5,
  hasLoadingLeadingCell,
  areLoadingRowsHidden = false,
}: LoadingRowsProps) {
  return Array(numOfRows)
    .fill(null)
    .map((_, index) => (
      <Row
        key={index}
        isDisabled
        hasLeadingCell={hasLoadingLeadingCell}
        className={loadingRowStyles({ isHidden: areLoadingRowsHidden })}
      >
        {Array(numOfColumns)
          .fill(null)
          .map((_, i) => (
            <Cell key={i} className="p-0">
              <div
                className="flex min-h-[42px] p-2"
                style={{
                  [loadingColumns?.[i]?.numeric
                    ? 'paddingLeft'
                    : 'paddingRight']:
                    `${hashCode((index + 1) * 11, (i + 1) * 13)}%`,
                }}
              >
                <Skeleton
                  shape="block"
                  className="block min-h-full w-full"
                  style={{
                    animationDelay: `-${(index * 160 + i * 90) % 1600}ms`,
                    animationDuration: '2s',
                  }}
                />
              </div>
            </Cell>
          ))}
      </Row>
    ));
}

export function TableError({ error }: { error: Error }) {
  return (
    <div className="flex flex-col items-stretch gap-4 p-2">
      <ErrorBanner error={error} className="rounded-md" />
    </div>
  );
}

function hashCode(num1: number, num2: number) {
  // Convert numbers to 32-bit integers
  num1 = num1 | 0;
  num2 = num2 | 0;

  // Simple hash function using bitwise operations
  let hash = num1;
  hash = (hash << 5) - hash + num2;
  hash = hash & hash; // Convert to 32-bit integer

  // Ensure positive hash
  hash = hash >>> 0;
  return hash % 60;
}
