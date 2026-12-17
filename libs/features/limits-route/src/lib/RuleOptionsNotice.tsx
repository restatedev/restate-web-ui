import { formatNumber } from '@restate/util-intl';
export function RuleOptionsNotice({ count }: { count: number }) {
  return (
    <p className="px-4 py-2 text-xs text-muted" role="status">
      Only the first {formatNumber(count)} rule patterns are listed. Paste a
      full pattern into the filter and press Enter to match it exactly.
    </p>
  );
}
