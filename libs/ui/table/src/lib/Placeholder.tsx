import { ErrorBanner } from '@restate/ui-error';
import { Skeleton } from '@restate/ui-loading';
import { tv } from '@restate/util-styles';
import type { PanelTableColumn } from './PanelTable';
import { Cell, Row } from './Row';
import { getStubCssWidth, STUB_HEIGHT, STUB_RADIUS } from './stubShape';

const loadingRowStyles = tv({
  variants: {
    isHidden: {
      true: 'invisible',
      false: 'duration-200 animate-in fade-in motion-reduce:animate-none',
    },
  },
});

const loadingCellStyles = tv({
  base: 'flex min-h-[42px] items-center px-2',
  variants: {
    numeric: { true: 'justify-end' },
  },
});

export interface LoadingRowsProps {
  numOfColumns: number;
  loadingColumns?: readonly Pick<
    PanelTableColumn,
    'numeric' | 'hideLabel' | 'width'
  >[];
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
                className={loadingCellStyles({
                  numeric: loadingColumns?.[i]?.numeric,
                })}
              >
                {!(
                  loadingColumns?.[i]?.hideLabel && loadingColumns[i].width
                ) && (
                  <Skeleton
                    shape="block"
                    style={{
                      width: getStubCssWidth(index, i),
                      height: STUB_HEIGHT,
                      borderRadius: STUB_RADIUS,
                      animationDelay: `-${(index * 160 + i * 90) % 1600}ms`,
                      animationDuration: '2s',
                    }}
                  />
                )}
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
