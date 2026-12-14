import { PopoverContent, usePopover } from '@restate/ui-popover';
import { type ComponentProps, useState } from 'react';

export function JournalPopoverContent(
  props: ComponentProps<typeof PopoverContent>,
) {
  const { isOpen } = usePopover();
  const [mounted, setMounted] = useState(false);
  if (!mounted) {
    if (!isOpen) return null;
    setMounted(true);
  }
  return <PopoverContent {...props} />;
}
