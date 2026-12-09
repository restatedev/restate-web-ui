import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { EditViewsDialog, type EditableView } from './EditViewsDialog';

const VIEWS: EditableView[] = [
  {
    id: 'pay',
    name: 'Payments',
    isDefault: true,
    details: [
      {
        label: 'Filters',
        values: [{ label: 'Service', operation: 'is', value: 'Payments' }],
      },
      { label: 'Sort', values: ['Created at, descending'] },
    ],
  },
  {
    id: 'ord',
    name: 'Failed orders',
    details: [
      {
        label: 'Filters',
        values: [
          { label: 'Status', operation: 'is', value: 'Failed' },
          { label: 'Service', operation: 'is', value: 'OrderWorkflow' },
        ],
      },
      { label: 'Columns', values: [], emptyText: 'Default' },
    ],
  },
];

function renderDialog(
  props: Partial<Parameters<typeof EditViewsDialog>[0]> = {},
) {
  const handlers = {
    onOpenChange: vi.fn(),
    onRename: vi.fn(),
    onDelete: vi.fn(),
    onOpen: vi.fn(),
    onCopyLink: vi.fn(),
    onSetDefault: vi.fn(),
    onMove: vi.fn(),
  };
  render(<EditViewsDialog isOpen views={VIEWS} {...handlers} {...props} />);
  return { ...handlers, user: userEvent.setup() };
}

function nameValue() {
  return (screen.getByLabelText('Name') as HTMLInputElement).value;
}

describe('EditViewsDialog', () => {
  it('shows what the selected view contains', () => {
    renderDialog({ initialId: 'ord' });
    const dialog = screen.getByRole('dialog', { name: 'Edit views' });
    expect(nameValue()).toBe('Failed orders');
    expect(within(dialog).getByText('Status')).toBeTruthy();
    expect(within(dialog).getByText('OrderWorkflow')).toBeTruthy();
    expect(
      within(dialog).getByText('Default', { selector: 'dd *' }),
    ).toBeTruthy();
  });

  it('switches views from the list', async () => {
    const { user } = renderDialog({ initialId: 'ord' });
    await user.click(screen.getByRole('row', { name: /Payments/ }));
    expect(nameValue()).toBe('Payments');
    expect(screen.getByText('Created at, descending')).toBeTruthy();
  });

  it('renames a view on Enter', async () => {
    const { user, onRename } = renderDialog({ initialId: 'pay' });
    const name = screen.getByLabelText('Name');
    await user.clear(name);
    await user.type(name, 'Card payments{Enter}');
    expect(onRename).toHaveBeenCalledWith('pay', 'Card payments');
    expect(document.activeElement).toBe(name);
  });

  it('puts the name back when it is cleared', async () => {
    const { user, onRename } = renderDialog({ initialId: 'pay' });
    await user.clear(screen.getByLabelText('Name'));
    await user.keyboard('{Enter}');
    expect(onRename).not.toHaveBeenCalled();
    expect(nameValue()).toBe('Payments');
  });

  it('asks before deleting', async () => {
    const { user, onDelete } = renderDialog({ initialId: 'ord' });
    await user.click(
      screen.getByRole('button', { name: 'Delete Failed orders' }),
    );
    expect(screen.getByText('Delete “Failed orders”?')).toBeTruthy();
    expect(onDelete).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    expect(onDelete).toHaveBeenCalledWith('ord');
  });

  it('makes a view the default and clears it again', async () => {
    const { user, onSetDefault } = renderDialog({ initialId: 'ord' });
    await user.click(screen.getByRole('switch'));
    expect(onSetDefault).toHaveBeenLastCalledWith('ord');
    await user.click(screen.getByRole('row', { name: /Payments/ }));
    await user.click(screen.getByRole('switch'));
    expect(onSetDefault).toHaveBeenLastCalledWith(undefined);
  });

  it('opens a view and closes the dialog', async () => {
    const { user, onOpen, onOpenChange } = renderDialog({ initialId: 'ord' });
    await user.click(screen.getByRole('button', { name: 'Open' }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(onOpen).toHaveBeenCalledWith('ord');
  });

  it('offers a drag handle for each view', () => {
    renderDialog();
    expect(screen.getByRole('button', { name: 'Move Payments' })).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Move Failed orders' }),
    ).toBeTruthy();
  });
});
