import { Cell } from '@restate/ui-table';
import { Skeleton } from '@restate/ui-loading';
import { formatNumber } from '@restate/util-intl';
import { formatOldestWait } from './waitingTimes';

export function DueNowCell({
  due,
  isLoading,
}: {
  due?: number;
  isLoading: boolean;
}) {
  return (
    <Cell>
      {isLoading ? (
        <Skeleton shape="text" className="h-3 w-10" />
      ) : due ? (
        <span className="tabular-nums">{formatNumber(due)}</span>
      ) : null}
    </Cell>
  );
}

export function OldestWaitCell({
  oldestDueAt,
  asOf,
  isLoading,
}: {
  oldestDueAt?: string;
  asOf?: string;
  isLoading: boolean;
}) {
  const wait = formatOldestWait(oldestDueAt, asOf);
  return (
    <Cell>
      {isLoading ? (
        <Skeleton shape="text" className="h-3 w-12" />
      ) : wait ? (
        <span className="tabular-nums">{wait}</span>
      ) : null}
    </Cell>
  );
}
