import { Badge } from '@restate/ui-badge';
import { Copy } from '@restate/ui-copy';
import { TruncateMiddle, TruncateWithTooltip } from '@restate/ui-tooltip';

interface VersionIdProps {
  value: string;
  hideCopy?: boolean;
}

export function VersionId({ value, hideCopy }: VersionIdProps) {
  return (
    <TruncateWithTooltip
      containerClassName="min-w-0"
      tooltipContent={<code className="wrap-anywhere">{value}</code>}
      copyText={value}
      hideCopy={hideCopy}
    >
      <TruncateMiddle text={value} start={4} end={7} className="flex" />
    </TruncateWithTooltip>
  );
}

export function CopyableVersionId({ value }: { value: string }) {
  return (
    <Badge size="sm" mono className="ml-1 min-w-0">
      <VersionId value={value} hideCopy />
      <Copy copyText={value} size="2xs" className="ml-1" />
    </Badge>
  );
}
