import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { vi } from 'vitest';
import { Button } from '@restate/ui-button';
import { DropdownItem } from '@restate/ui-dropdown';
import { SplitButton } from './SplitButton';

function RowActions({ onSelect = vi.fn() }: { onSelect?: VoidFunction }) {
  return (
    <MemoryRouter>
      <SplitButton
        menus={
          <>
            <DropdownItem value="edit">Edit…</DropdownItem>
            <DropdownItem value="delete">Delete…</DropdownItem>
          </>
        }
        onSelect={onSelect}
      >
        <Button variant="secondary">Edit</Button>
      </SplitButton>
    </MemoryRouter>
  );
}

describe('SplitButton', () => {
  it('builds the main action only once the pointer reaches the button', async () => {
    const user = userEvent.setup();
    render(<RowActions />);
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();

    await user.hover(screen.getByRole('button', { name: 'Actions' }));

    expect(screen.getByRole('button', { name: 'Edit' })).toBeTruthy();
  });

  it('builds the main action when the menu button gets focus', async () => {
    const user = userEvent.setup();
    render(<RowActions />);

    await user.tab();

    expect(screen.getByRole('button', { name: 'Edit' })).toBeTruthy();
  });

  it('opens the menu from the keyboard and selects an item', async () => {
    const onSelect = vi.fn();
    const user = userEvent.setup();
    render(<RowActions onSelect={onSelect} />);

    await user.tab();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('menu')).toBeTruthy();
    await user.keyboard('{ArrowDown}{Enter}');

    expect(onSelect).toHaveBeenCalledWith('delete');
  });
});
