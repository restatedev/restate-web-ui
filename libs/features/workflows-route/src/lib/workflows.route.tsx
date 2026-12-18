import { ContentPanel } from '@restate/ui-content-panel';
import { IconName } from '@restate/ui-icons';
import { ListPageHeader } from '@restate/ui-layout';
import { Link } from '@restate/ui-link';
import { WorkflowRuns } from './WorkflowRuns';

function Component() {
  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <ListPageHeader icon={IconName.Workflow} title="Workflows">
        Every run, in progress or finished. Open one to see its progress,
        interactions and state.{' '}
        <Link
          href="https://docs.restate.dev/foundations/services#workflow"
          variant="secondary"
          target="_blank"
          rel="noopener noreferrer"
        >
          Learn more
        </Link>
      </ListPageHeader>
      <ContentPanel>
        <WorkflowRuns />
      </ContentPanel>
    </div>
  );
}

export const workflows = { Component };
