import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { useListData } from 'react-stately';
import { FormFieldMultiCombobox } from './MultiCombobox';

interface Item {
  id: string;
  textValue: string;
  detail?: string;
  disabled?: boolean;
}

function Tag({ item, onRemove }: { item: Item; onRemove?: VoidFunction }) {
  useState(item.id);

  return <button onClick={onRemove}>{item.textValue}</button>;
}

function EditableTag({
  item,
  onUpdate,
}: {
  item: Item;
  onUpdate?: (item: Item) => void;
}) {
  return (
    <input
      aria-label="Edit tag"
      value={item.textValue}
      onChange={(event) =>
        onUpdate?.({ ...item, textValue: event.currentTarget.value })
      }
    />
  );
}

function Harness() {
  const selectedList = useListData<Item>({
    initialItems: [
      { id: 'alpha', textValue: 'Alpha' },
      { id: 'beta', textValue: 'Beta' },
    ],
  });

  return (
    <FormFieldMultiCombobox
      label="Items"
      items={[]}
      selectedList={selectedList}
    >
      {Tag}
    </FormFieldMultiCombobox>
  );
}

function HiddenTagHarness() {
  const selectedList = useListData<Item>({
    initialItems: [
      { id: 'alpha', textValue: 'Alpha' },
      { id: 'beta', textValue: 'Beta' },
      { id: 'gamma', textValue: 'Gamma' },
    ],
  });

  return (
    <FormFieldMultiCombobox
      label="Items"
      items={[]}
      selectedList={selectedList}
      isItemHidden={(key) => key === 'alpha'}
      canRemoveItem={(key) => key !== 'gamma'}
      maxVisibleTags={1}
      tagOverflowStrategy="partial"
    >
      {Tag}
    </FormFieldMultiCombobox>
  );
}

function InlineTagHarness() {
  const selectedList = useListData<Item>({
    initialItems: [{ id: 'alpha', textValue: 'Alpha' }],
  });

  return (
    <FormFieldMultiCombobox
      label="Items"
      items={[]}
      selectedList={selectedList}
    >
      {(props) => <EditableTag {...props} />}
    </FormFieldMultiCombobox>
  );
}

function RemoveTagHarness() {
  const selectedList = useListData<Item>({
    initialItems: [{ id: 'alpha', textValue: 'Alpha' }],
  });

  return (
    <FormFieldMultiCombobox
      label="Items"
      items={[{ id: 'beta', textValue: 'Beta' }]}
      selectedList={selectedList}
    >
      {Tag}
    </FormFieldMultiCombobox>
  );
}

function DynamicItemsHarness({
  onOpenChange,
}: {
  onOpenChange?: (isOpen: boolean) => void;
}) {
  const [items, setItems] = useState<Item[]>([
    { id: 'pattern', textValue: 'Pattern', detail: 'No patterns' },
  ]);
  const selectedList = useListData<Item>({ initialItems: [] });

  return (
    <>
      <button
        onClick={() =>
          setItems([
            {
              id: 'pattern',
              textValue: 'Pattern',
              detail: 'Pattern: example/**',
            },
            { id: 'scope', textValue: 'Scope', detail: 'Scope filter' },
          ])
        }
      >
        Resolve schema
      </button>
      <FormFieldMultiCombobox
        label="Filters"
        items={items}
        selectedList={selectedList}
        renderOption={(item) => item.detail}
        showSectionTitle={false}
        onOpenChange={onOpenChange}
      />
    </>
  );
}

function InputSubmitHarness({
  onInputSubmit,
}: {
  onInputSubmit: (value: string) => boolean;
}) {
  const selectedList = useListData<Item>({ initialItems: [] });

  return (
    <FormFieldMultiCombobox
      label="Filters"
      items={[
        { id: 'service', textValue: 'Service', disabled: true },
        { id: 'service-key', textValue: 'Service key' },
        { id: 'key', textValue: 'Key' },
        { id: 'scope', textValue: 'Scope' },
      ]}
      selectedList={selectedList}
      onInputSubmit={onInputSubmit}
    >
      {Tag}
    </FormFieldMultiCombobox>
  );
}

describe('FormFieldMultiCombobox tag rendering', () => {
  it('removes the last editable tag in this field, skipping a required selection', async () => {
    render(<HiddenTagHarness />);
    const input = screen.getByRole('combobox');
    fireEvent.keyDown(input, { key: 'Backspace' });
    expect(screen.queryByText('Beta')).toBeNull();
    expect(screen.getByText('Gamma')).toBeTruthy();
    fireEvent.keyDown(input, { key: 'Backspace' });
    expect(screen.getByText('Gamma')).toBeTruthy();
  });

  it('leaves hidden items out of the tags and the overflow count', () => {
    render(<HiddenTagHarness />);

    expect(screen.queryByRole('button', { name: 'Alpha' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Gamma' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '1 more item' })).toBeTruthy();
  });

  it('keeps tag hooks isolated when a tag is removed', () => {
    render(<Harness />);

    fireEvent.click(screen.getByRole('button', { name: 'Alpha' }));

    expect(screen.queryByText('Alpha')).toBeNull();
    expect(screen.getByRole('button', { name: 'Beta' })).toBeTruthy();
  });

  it('preserves an inline tag subtree while its item is updated', async () => {
    const user = userEvent.setup();
    render(<InlineTagHarness />);
    const input = screen.getByRole('textbox', { name: 'Edit tag' });

    await user.type(input, 'x');

    expect(screen.getByRole('textbox', { name: 'Edit tag' })).toBe(input);
    expect((input as HTMLInputElement).value).toBe('Alphax');
  });

  it('opens the options when focus returns to the search field after removing a tag', async () => {
    const user = userEvent.setup();
    render(<RemoveTagHarness />);

    await user.click(screen.getByRole('button', { name: 'Alpha' }));
    const combobox = screen.getByRole('combobox', { name: 'Items' });

    expect(document.activeElement).toBe(combobox);
    expect(combobox.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('option', { name: 'Beta' })).toBeTruthy();
  });

  it('keeps the keyboard focus ring on the search control rather than the raw input', async () => {
    const user = userEvent.setup();
    render(<RemoveTagHarness />);

    const combobox = screen.getByRole('combobox', { name: 'Items' });
    await user.click(combobox);
    await user.keyboard('{Escape}{ArrowDown}');

    expect(document.activeElement).toBe(combobox);
    expect(combobox.getAttribute('aria-expanded')).toBe('true');
    expect(combobox.className).toContain('border-0!');
    expect(combobox.className).toContain('shadow-none!');
    expect(combobox.className).toContain('ring-0!');
    expect(combobox.className).toContain('outline-none!');
  });

  it('uses updated items after an asynchronous schema change', async () => {
    const user = userEvent.setup();
    render(<DynamicItemsHarness />);

    await user.click(screen.getByRole('button', { name: 'Resolve schema' }));
    await user.click(screen.getByRole('combobox', { name: 'Filters' }));

    expect(
      await screen.findByRole('option', { name: 'Pattern: example/**' }),
    ).toBeTruthy();
    expect(screen.getByRole('option', { name: 'Scope filter' })).toBeTruthy();
  });

  it('keeps the popover open while filtering updated items', async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();
    render(<DynamicItemsHarness onOpenChange={onOpenChange} />);

    await user.click(screen.getByRole('button', { name: 'Resolve schema' }));
    const combobox = screen.getByRole('combobox', { name: 'Filters' });
    await user.click(combobox);
    onOpenChange.mockClear();

    await user.type(combobox, 'scope');

    expect(combobox.getAttribute('aria-expanded')).toBe('true');
    expect(onOpenChange.mock.calls.some(([isOpen]) => isOpen === false)).toBe(
      false,
    );
    expect(screen.getByRole('option', { name: 'Scope filter' })).toBeTruthy();
  });

  it('submits the typed text on Enter when it is not a whole option name', async () => {
    const user = userEvent.setup();
    const onInputSubmit = vi.fn(() => true);
    render(<InputSubmitHarness onInputSubmit={onInputSubmit} />);

    await user.type(
      screen.getByRole('combobox', { name: 'Filters' }),
      'user-1{Enter}',
    );

    expect(onInputSubmit).toHaveBeenCalledWith('user-1');
  });

  it('submits a key that is only part of an option name', async () => {
    const user = userEvent.setup();
    const onInputSubmit = vi.fn(() => true);
    render(<InputSubmitHarness onInputSubmit={onInputSubmit} />);

    await user.type(
      screen.getByRole('combobox', { name: 'Filters' }),
      'co{Enter}',
    );

    expect(onInputSubmit).toHaveBeenCalledWith('co');
    expect(screen.queryByRole('button', { name: 'Scope' })).toBeNull();
  });

  it('picks the option named by the typed text on Enter', async () => {
    const user = userEvent.setup();
    const onInputSubmit = vi.fn(() => true);
    render(<InputSubmitHarness onInputSubmit={onInputSubmit} />);

    await user.type(
      screen.getByRole('combobox', { name: 'Filters' }),
      'scope{Enter}',
    );

    expect(onInputSubmit).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Scope' })).toBeTruthy();
  });

  it('keeps disabled fields out of Enter selection and direct submission', async () => {
    const user = userEvent.setup();
    const onInputSubmit = vi.fn(() => true);
    render(<InputSubmitHarness onInputSubmit={onInputSubmit} />);

    const input = screen.getByRole('combobox', { name: 'Filters' });
    await user.type(input, 'Service{Enter}');
    expect(onInputSubmit).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: /^Service/ })).toBeNull();
    await user.clear(input);
    await user.keyboard('{Enter}');
    expect(screen.getByRole('button', { name: 'Service key' })).toBeTruthy();
  });

  it('picks the highlighted option on Enter instead of submitting the text', async () => {
    const user = userEvent.setup();
    const onInputSubmit = vi.fn(() => true);
    render(<InputSubmitHarness onInputSubmit={onInputSubmit} />);

    await user.type(
      screen.getByRole('combobox', { name: 'Filters' }),
      'sco{ArrowDown}{Enter}',
    );

    expect(onInputSubmit).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Scope' })).toBeTruthy();
  });
});
