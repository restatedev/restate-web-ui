import { Icon, IconName } from '@restate/ui-icons';

export interface ScopeMarkProps {
  value?: string;
  className?: string;
}

export function ScopeMark({ value, className }: ScopeMarkProps) {
  return (
    <>
      <Icon
        name={IconName.Scope}
        size="xs"
        tone="subtle"
        className={className}
      />
      <span className="sr-only">Scope {value}</span>
    </>
  );
}
