import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { WorkflowRunTarget } from './WorkflowRunTarget';

describe('WorkflowRunTarget', () => {
  it('renders a non-animated chevron inside a linked Workflow ID chip', () => {
    render(
      <MemoryRouter>
        <WorkflowRunTarget
          identity={{
            scope: 'workflows',
            service: 'StatefulWorkflow',
            id: 'workflow-1352',
          }}
          href="/workflows/StatefulWorkflow/workflow-1352?scope=workflows"
          showService={false}
        />
      </MemoryRouter>,
    );

    const link = screen.getByRole('link', {
      name: 'Workflow run Scope workflows · StatefulWorkflow / workflow-1352',
    });
    const idChip = screen.getByText('workflow-1352').closest('[data-chip]');
    const chevron = link.querySelector('.lucide-chevron-right');

    expect(chevron?.closest('[data-chip]')).toBe(idChip);
    expect(chevron?.getAttribute('class')).toContain('-mr-1');
    expect(chevron?.getAttribute('class')).not.toContain('group-hover');
  });

  it('keeps the end of a long workflow ID', () => {
    render(
      <MemoryRouter>
        <WorkflowRunTarget
          identity={{
            service: 'Checkout',
            id: '7714f07a-5fce-46d5-979e-a6ba8b655411',
          }}
          density="tight"
        />
      </MemoryRouter>,
    );

    expect(screen.getByText('55411')).toBeTruthy();
  });

  it('can cut a short workflow ID too', () => {
    render(
      <MemoryRouter>
        <WorkflowRunTarget
          identity={{ service: 'Checkout', id: 'acct-1003' }}
          density="tight"
        />
      </MemoryRouter>,
    );

    expect(
      screen.getByText('acct-1003').closest('[data-truncate-tooltip]')
        ?.parentElement?.className,
    ).toContain('text-ellipsis');
  });
});
