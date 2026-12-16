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
          className="max-md:mr-auto"
        >
          <div className="relative">
            <Icon
              name={IconName.ScanSearch}
              size="sm"
              className="aspect-square opacity-70"
            />
            {isPartial && (
              <StatusDot
                intent="warning"
                size="xs"
                className="absolute -top-1 -right-1"
              />
            )}
          </div>
          <span className="max-[26rem]:sr-only">Scan</span>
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
