import { ContentPanel } from '@restate/ui-content-panel';
import { IconName } from '@restate/ui-icons';
import { ListPageHeader } from '@restate/ui-layout';
import { Link } from '@restate/ui-link';
import { VirtualObjectInstances } from './VirtualObjectInstances';

function Component() {
  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <ListPageHeader icon={IconName.VirtualObject} title="Virtual Objects">
        Every object, busy or idle. Open one to see its state, its inbox and who
        holds its lock.{' '}
        <Link
          href="https://docs.restate.dev/foundations/services#virtual-object"
          variant="secondary"
          target="_blank"
          rel="noopener noreferrer"
        >
          Learn more
        </Link>
      </ListPageHeader>
      <ContentPanel>
        <VirtualObjectInstances />
      </ContentPanel>
    </div>
  );
}

export const virtualObjects = { Component };
