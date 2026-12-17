import { useRestateContext } from '@restate/features-restate-context';
import { ContentPanelToolbar, RefreshButton } from '@restate/ui-content-panel';
import { Link } from '@restate/ui-link';
import { Icon, IconName } from '@restate/ui-icons';
import { keyInvocationsHref } from '@restate/util-invocation-links';

interface KeyInvocationsToolbarProps {
  identity: { service: string; key: string; scope?: string };
  isFetching: boolean;
  onRefresh: VoidFunction;
  label: string;
}

export function ViewInInvocationsLink({
  href,
  className,
}: {
  href: string;
  className?: string;
}) {
  return (
    <Link
      href={href}
      variant="toolbar"
      aria-label="View in Invocations"
      preserveQueryParams={false}
      className={className}
    >
      <span className="@max-[22rem]/detail-tabs:hidden">
        <span className="@max-[25rem]/detail-tabs:hidden">View in</span>{' '}
        Invocations
      </span>
      <Icon name={IconName.ArrowUpRight} size="sm" />
    </Link>
  );
}

export function KeyInvocationsToolbar({
  identity,
  isFetching,
  onRefresh,
  label,
}: KeyInvocationsToolbarProps) {
  const { baseUrl } = useRestateContext();
  return (
    <ContentPanelToolbar variant="actions">
      <ViewInInvocationsLink href={keyInvocationsHref(baseUrl, identity)} />
      <RefreshButton
        label={label}
        isFetching={isFetching}
        onClick={onRefresh}
      />
    </ContentPanelToolbar>
  );
}
