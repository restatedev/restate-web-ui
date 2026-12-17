import { Button } from '@restate/ui-button';
import {
  Dropdown,
  DropdownItem,
  DropdownMenu,
  type DropdownMenuSelection,
  DropdownPopover,
  DropdownSection,
  DropdownTrigger,
} from '@restate/ui-dropdown';
import { Icon, IconName } from '@restate/ui-icons';
import { HoverTooltip } from '@restate/ui-tooltip';
import type { PanelTableColumn } from './PanelTable';

export interface TableColumnSelection {
  options: readonly Pick<PanelTableColumn, 'id' | 'name' | 'menuLabel'>[];
  selected: readonly string[];
  onChange: (selection: DropdownMenuSelection) => void;
}

interface TableColumnsProps {
  selection?: TableColumnSelection;
  columns: PanelTableColumn[];
  hidden: ReadonlySet<string>;
  locked?: string;
  onHiddenChange: (hidden: Set<string>) => void;
  onResetWidths?: () => void;
}

export function ResetWidths({ onReset }: { onReset: () => void }) {
  return (
    <HoverTooltip content="Reset column widths" hideAfterPress>
      <Button
        variant="icon"
        size="sm"
        aria-label="Reset column widths"
        onClick={onReset}
      >
        <Icon name={IconName.RetryNow} size="sm" />
      </Button>
    </HoverTooltip>
  );
}

export function TableColumns({
  selection,
  columns,
  hidden,
  locked,
  onHiddenChange,
  onResetWidths,
}: TableColumnsProps) {
  const options =
    selection?.options ??
    columns.filter(({ isRowHeader, hideLabel }) => !isRowHeader && !hideLabel);
  const selected =
    selection?.selected ??
    options
      .filter(({ id }) => id === locked || !hidden.has(id))
      .map(({ id }) => id);

  function changeLocalSelection(keys: DropdownMenuSelection) {
    const next = new Set(hidden);
    for (const { id } of options) {
      if (id === locked) continue;
      if (keys === 'all' || keys.has(id)) next.delete(id);
      else next.add(id);
    }
    onHiddenChange(next);
  }

  return (
    <Dropdown>
      <DropdownTrigger>
        <HoverTooltip content="Columns" hideAfterPress>
          <Button variant="icon" size="sm" aria-label="Columns">
            <Icon name={IconName.SlidersVertical} size="sm" />
          </Button>
        </HoverTooltip>
      </DropdownTrigger>
      <DropdownPopover placement="bottom end">
        <DropdownSection title="Columns">
          <DropdownMenu
            aria-label="Visible columns"
            selectable
            multiple
            shouldCloseOnSelect={false}
            selectedItems={selected}
            disabledItems={locked ? [locked] : []}
            onSelect={selection?.onChange ?? changeLocalSelection}
          >
            {options.map(({ id, name, menuLabel }) => (
              <DropdownItem key={id} value={id}>
                {menuLabel ?? name}
              </DropdownItem>
            ))}
          </DropdownMenu>
        </DropdownSection>
        <DropdownSection>
          <DropdownMenu
            aria-label="Column settings"
            onSelect={(key) => {
              if (key === 'show-all') onHiddenChange(new Set());
              if (key === 'reset') onResetWidths?.();
            }}
          >
            {!selection && (
              <DropdownItem value="show-all" isDisabled={!hidden.size}>
                Show all columns
              </DropdownItem>
            )}
            <DropdownItem value="reset" isDisabled={!onResetWidths}>
              Reset column widths
            </DropdownItem>
          </DropdownMenu>
        </DropdownSection>
      </DropdownPopover>
    </Dropdown>
  );
}
