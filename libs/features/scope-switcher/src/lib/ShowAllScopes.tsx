import { Icon, IconName } from '@restate/ui-icons';
import { Link } from '@restate/ui-link';
import { useScopeHref } from './useScopeHref';

export function ShowAllScopes({ className }: { className?: string }) {
  const getHref = useScopeHref();
  return (
    <Link
      variant="icon"
      href={getHref()}
      preserveQueryParams={false}
      aria-label="Show all scopes"
      className={className}
    >
      <Icon name={IconName.X} size="xs" />
    </Link>
  );
}
