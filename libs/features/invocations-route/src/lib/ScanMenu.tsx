import { Button } from '@restate/ui-button';
import {
  Dropdown,
  DropdownItem,
  DropdownMenu,
  DropdownPopover,
  DropdownSection,
  DropdownTrigger,
} from '@restate/ui-dropdown';
import { Icon, IconName } from '@restate/ui-icons';
import { StatusDot } from '@restate/ui-loading';

export type ScanMode = 'partial' | 'complete';

export interface ScanMenuProps {
  scan: ScanMode;
  onScanChange: (scan: ScanMode) => void;
}

export function ScanMenu({ scan, onScanChange }: ScanMenuProps) {
  const isPartial = scan === 'partial';

  return (
    <Dropdown>
      <DropdownTrigger>
        <Button
          variant="ghost"
          size="lg"
          aria-label={isPartial ? 'Scan, partial scan' : undefined}
          className="relative max-md:mr-auto"
        >
          {isPartial && (
            <StatusDot
              intent="warning"
              size="xs"
              className="pointer-events-none absolute -left-0.75"
            />
          )}
          Scan
          <Icon name={IconName.ChevronsUpDown} size="sm" tone="dimmed" />
        </Button>
      </DropdownTrigger>
      <DropdownPopover>
        <DropdownSection title="Scan">
          <DropdownMenu
            selectable
            selectedItems={[scan]}
            onSelect={(key) => onScanChange(key as ScanMode)}
            aria-label="Scan"
          >
            <DropdownItem value="partial">
              <div className="flex flex-col gap-0.5 whitespace-normal">
                <span>Partial</span>
                <span className="text-xs font-normal opacity-70">
                  Loads a sample. Some matches may be missing.
                </span>
              </div>
            </DropdownItem>
            <DropdownItem value="complete">
              <div className="flex flex-col gap-0.5 whitespace-normal">
                <span>Complete</span>
                <span className="text-xs font-normal opacity-70">
                  Searches all invocations. Large lists may take longer.
                </span>
              </div>
            </DropdownItem>
          </DropdownMenu>
        </DropdownSection>
      </DropdownPopover>
    </Dropdown>
  );
}
