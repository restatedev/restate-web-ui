import type { Invocation } from '@restate/data-access-admin-api-spec';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { WorkflowRunActions } from './WorkflowRunActions';

const { setEditState } = vi.hoisted(() => ({ setEditState: vi.fn() }));

vi.mock('@restate/features-edit-state', () => ({
  useEditStateContext: () => setEditState,
}));

const row = {
  service: 'acme.Signup',
  key: 'user.1',
  scope: 'eu',
  invocation: { id: 'inv_123', status: 'running' } as Invocation,
};

async function openMenu() {
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <WorkflowRunActions row={row} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await user.click(screen.getByRole('button', { name: 'Actions' }));
  return user;
}

describe('WorkflowRunActions', () => {
  beforeEach(() => setEditState.mockClear());

  it.each([
    ['Edit state…', false],
    ['Delete state…', true],
  ])(
    'opens the state dialog of the run from “%s”',
    async (name, isDeleting) => {
      const user = await openMenu();

      await user.click(screen.getByRole('menuitem', { name }));

      expect(setEditState).toHaveBeenCalledExactlyOnceWith({
        isEditing: true,
        isDeleting,
        objectKey: 'user.1',
        service: 'acme.Signup',
        scope: 'eu',
        resolveCodecMetadata: true,
      });
    },
  );

  it('keeps the invocation actions apart from the state dialog', async () => {
    const user = await openMenu();

    await user.click(screen.getByRole('menuitem', { name: /Kill/ }));

    expect(setEditState).not.toHaveBeenCalled();
  });
});
