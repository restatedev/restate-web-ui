import type { PropsWithChildren } from 'react';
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

export interface ViewMenuProps {
  scan: ScanMode;
  onScanChange: (scan: ScanMode) => void;
}

export function ViewMenu({
  scan,
  onScanChange,
  children,
}: PropsWithChildren<ViewMenuProps>) {
  const isPartial = scan === 'partial';

  return (
    <Dropdown>
      <DropdownTrigger>
        <Button
          variant="secondary"
          aria-label={isPartial ? 'View, partial scan' : undefined}
          className="relative flex items-center gap-1.5 self-end rounded-lg p-0.5 px-2 text-0.5xs max-sm:py-1.25"
        >
          <Icon
            name={IconName.TableProperties}
            size="sm"
            className="aspect-square opacity-70"
          />
          <span className="max-sm:sr-only">View</span>
          {isPartial && (
            <StatusDot
              intent="warning"
              size="xs"
              className="absolute -top-0.75 -right-0.75"
            />
          )}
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
                  Loads fast, but may leave some invocations out
                </span>
              </div>
            </DropdownItem>
            <DropdownItem value="complete">
              <div className="flex flex-col gap-0.5 whitespace-normal">
                <span>Complete</span>
                <span className="text-xs font-normal opacity-70">
                  Scans every invocation for exact totals and sorting
                </span>
              </div>
            </DropdownItem>
          </DropdownMenu>
        </DropdownSection>
        {children}
      </DropdownPopover>
    </Dropdown>
  );
}
