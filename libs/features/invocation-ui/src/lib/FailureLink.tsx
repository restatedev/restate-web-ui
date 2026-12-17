import { useRestateContext } from '@restate/features-restate-context';
import { Link } from '@restate/ui-link';
import { usePopover } from '@restate/ui-popover';
import { getSearchParams } from '@restate/util-panel';
import { useLocation } from 'react-router';

export function FailureLink({
  invocationId,
  commandIndex,
}: {
  invocationId: string;
  commandIndex?: number;
}) {
  const { baseUrl } = useRestateContext();
  const { pathname, search } = useLocation();
  const { close } = usePopover();
  const path = `${baseUrl}/invocations/${invocationId}`;
  const hasCommand =
    commandIndex !== undefined &&
    commandIndex > 0 &&
    Number.isInteger(commandIndex);
  if (pathname === path && !hasCommand) return null;
  const query = pathname === path ? search : getSearchParams(search);
  const hash = hasCommand ? `#command-${commandIndex}` : '';
  return (
    <Link href={`${path}${query === '?' ? '' : query}${hash}`} onClick={close}>
      {hasCommand ? `Go to command #${commandIndex}` : 'Open invocation'}
    </Link>
  );
}
