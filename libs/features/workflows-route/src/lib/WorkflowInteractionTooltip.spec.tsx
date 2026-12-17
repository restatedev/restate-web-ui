import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, vi } from 'vitest';
import { WorkflowInteractionTooltip } from './WorkflowInteractionTooltip';

afterEach(() => {
  vi.useRealTimers();
});

describe('WorkflowInteractionTooltip', () => {
  it('defines interactions beside a tab without nesting a button', async () => {
    vi.useFakeTimers();
    render(
      <MemoryRouter>
        <WorkflowInteractionTooltip variant="tab">
          Interactions
        </WorkflowInteractionTooltip>
      </MemoryRouter>,
    );

    const indicator = screen.getByRole('img', {
      name: 'About Workflow interactions',
    });
    expect(screen.queryByRole('button')).toBeNull();

    fireEvent.mouseEnter(indicator.parentElement!);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });

    expect(screen.getByRole('tooltip').textContent).toContain(
      'Interactions are calls to Workflow handlers other than run, such as a status check or a signal.',
    );
    expect(screen.queryByRole('link')).toBeNull();
  });
});
