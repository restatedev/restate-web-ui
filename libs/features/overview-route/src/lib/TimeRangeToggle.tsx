import {
  Dropdown,
  DropdownTrigger,
  DropdownPopover,
  DropdownMenu,
  DropdownItem,
  DropdownSection,
} from '@restate/ui-dropdown';
import { ChartContextTrigger } from '@restate/features-status-chart';
import type { CompletionTimeRange } from './completionBuckets';

const COMPLETION_RANGES = [
  { value: 'PT1H', label: '1h', contextLabel: 'Past hour' },
  { value: 'P1D', label: '24h', contextLabel: 'Past 24 hours' },
  { value: 'ALL', label: 'Overall', contextLabel: 'Overall' },
] as const;

export function TimeRangeDropdown<T extends string>({
  title,
  ranges,
  value,
  onChange,
}: {
  title: string;
  ranges: readonly { value: T; label: string; contextLabel: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  const contextLabel =
    ranges.find((range) => range.value === value)?.contextLabel ??
    ranges[0]?.contextLabel;

  return (
    <Dropdown>
      <DropdownTrigger>
        <ChartContextTrigger>{contextLabel}</ChartContextTrigger>
      </DropdownTrigger>
      <DropdownPopover>
        <DropdownSection title={title}>
          <DropdownMenu
            selectable
            selectedItems={[value]}
            onSelect={(key) => key && onChange(key as T)}
            aria-label={title}
          >
            {ranges.map((range) => (
              <DropdownItem key={range.value} value={range.value}>
                {range.label}
              </DropdownItem>
            ))}
          </DropdownMenu>
        </DropdownSection>
      </DropdownPopover>
    </Dropdown>
  );
}

export function CompletionTimeRangeToggle({
  value,
  onChange,
}: {
  value: CompletionTimeRange;
  onChange: (value: CompletionTimeRange) => void;
}) {
  return (
    <TimeRangeDropdown
      title="Completed time range"
      ranges={COMPLETION_RANGES}
      value={value}
      onChange={onChange}
    />
  );
}
