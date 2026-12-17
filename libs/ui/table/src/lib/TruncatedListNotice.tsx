import { formatNumber } from '@restate/util-intl';

interface TruncatedListNoticeProps {
  count: number;
  label: string;
}

export function TruncatedListNotice({
  count,
  label,
}: TruncatedListNoticeProps) {
  return (
    <div className="px-4 pt-3 pb-2 text-xs text-muted">
      Showing the first {formatNumber(count)} {label.toLowerCase()}. More are
      available.
    </div>
  );
}
