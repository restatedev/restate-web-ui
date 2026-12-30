import { Icon, IconName } from '@restate/ui-icons';
import { tv } from '@restate/util-styles';

const styles = tv({ base: 'text-scope' });

export interface ScopeMarkProps {
  value?: string;
  className?: string;
}

export function ScopeMark({ value, className }: ScopeMarkProps) {
  return (
    <>
      <Icon name={IconName.Scope} size="xs" className={styles({ className })} />
      <span className="sr-only">Scope {value}</span>
    </>
  );
}
