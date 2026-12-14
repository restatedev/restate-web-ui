import type { Invocation } from '@restate/data-access-admin-api-spec';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { Actions } from './Actions';
import { PauseInvocation } from './PauseInvocation';

describe('Actions', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('only prepares secondary actions when the menu opens', async () => {
    const user = userEvent.setup();
    const preparePause = vi.spyOn(PauseInvocation, 'getFormData');
    const invocation = { id: 'inv_123', status: 'running' } as Invocation;
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <Actions invocation={invocation} />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(preparePause).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Actions' }));
    expect(preparePause).toHaveBeenCalledWith(invocation.id);
    expect(
      screen.getByRole('menuitem', { name: /Pause/ }).getAttribute('href'),
    ).toContain('pause-invocation=inv_123');
  });
});
