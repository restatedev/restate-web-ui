import { Button } from '@restate/ui-button';
import { Icon, IconName } from '@restate/ui-icons';
import { SegmentedControl } from '@restate/ui-tabs';
import { HoverTooltip } from '@restate/ui-tooltip';
import { useThemePreference } from './useThemePreference';

const OPTIONS = [
  {
    value: 'system' as const,
    label: 'Same as system',
    icon: IconName.Laptop,
  },
  { value: 'light' as const, label: 'Light', icon: IconName.Sun },
  { value: 'dark' as const, label: 'Dark', icon: IconName.Moon },
];

export function ThemeSwitch({ isCompact = false }: { isCompact?: boolean }) {
  const [preference, setPreference] = useThemePreference();

  if (!isCompact) {
    return (
      <SegmentedControl
        label="Theme"
        options={OPTIONS}
        value={preference}
        onChange={setPreference}
      />
    );
  }

  const index = OPTIONS.findIndex((option) => option.value === preference);
  const current = OPTIONS[index]!;
  const next = OPTIONS[(index + 1) % OPTIONS.length]!;
  return (
    <HoverTooltip
      content={`Theme: ${current.label.toLowerCase()}`}
      placement="right"
      offset={12}
    >
      <Button
        variant="icon"
        size="lg"
        aria-label={`Theme: ${current.label}. Switch to ${next.label}`}
        onClick={() => setPreference(next.value)}
      >
        <Icon name={current.icon} size="md" tone="subtle" />
      </Button>
    </HoverTooltip>
  );
}
