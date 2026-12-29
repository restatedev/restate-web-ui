import { StateMovedNotice } from '@restate/features-state-object-route';
import { ContentPanel } from '@restate/ui-content-panel';
import { IconName } from '@restate/ui-icons';
import { ListPageHeader } from '@restate/ui-layout';
import { ScopeChip } from '@restate/features-scope-switcher';
import { Link } from '@restate/ui-link';
import { WorkflowRuns } from './WorkflowRuns';

function Component() {
  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <ListPageHeader
        icon={IconName.Workflow}
        title="Workflows"
        trailing={<ScopeChip />}
      >
        Multi-step processes that keep their progress, one per workflow ID.{' '}
        <Link
          href="https://docs.restate.dev/foundations/services#workflow"
          variant="secondary"
          target="_blank"
          rel="noopener noreferrer"
        >
          Learn more
        </Link>
      </ListPageHeader>
      <StateMovedNotice className="mx-4 mb-2 max-w-[88ch]" />
      <ContentPanel>
        <WorkflowRuns />
      </ContentPanel>
    </div>
  );
}

export const workflows = { Component };
