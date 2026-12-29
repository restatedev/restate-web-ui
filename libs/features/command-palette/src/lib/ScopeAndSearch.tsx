import { useRestateContext } from '@restate/features-restate-context';
import { ScopeSwitcher } from '@restate/features-scope-switcher';
import { useIsFeatureFlagEnabled } from '@restate/util-feature-flag';
import { CommandPaletteTrigger } from './CommandPaletteTrigger';

export function ScopeAndSearch() {
  const isEnabled = useIsFeatureFlagEnabled('FEATURE_SCOPE_SWITCHER');
  const { scope } = useRestateContext();
  if (!isEnabled && !scope) return <CommandPaletteTrigger />;

  return (
    <li className="mb-1.5">
      <ul className="flex gap-1.5 group-data-[collapsed=true]/sidebar:flex-col">
        <ScopeSwitcher />
        <CommandPaletteTrigger isIconOnly />
      </ul>
    </li>
  );
}
