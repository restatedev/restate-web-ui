import { StateMovedNotice } from '@restate/features-state-object-route';
import { ContentPanel } from '@restate/ui-content-panel';
import { IconName } from '@restate/ui-icons';
import { ListPageHeader, PageTitle } from '@restate/ui-layout';
import { Link } from '@restate/ui-link';
import { VirtualObjectInstances } from './VirtualObjectInstances';

function Component() {
  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <PageTitle name="Virtual Objects" />
      <ListPageHeader icon={IconName.VirtualObject} title="Virtual Objects">
        Stateful entities, one per key, updated by one invocation at a time.{' '}
        <Link
          href="https://docs.restate.dev/foundations/services#virtual-object"
          variant="secondary"
          target="_blank"
          rel="noopener noreferrer"
        >
          Learn more
        </Link>
      </ListPageHeader>
      <StateMovedNotice className="mx-4 mb-2 max-w-[88ch]" />
      <ContentPanel>
        <VirtualObjectInstances />
      </ContentPanel>
    </div>
  );
}

export const virtualObjects = { Component };
