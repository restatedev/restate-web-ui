import { PropsWithChildren } from 'react';
import { TooltipTrigger } from 'react-aria-components';

// Slow to appear, quick to go: passing over a button doesn't pop a tooltip,
// and one that did open gets out of the way as soon as the pointer leaves.
// Once a tooltip is open, neighbouring ones open at once (React Aria's warm-up),
// and keyboard focus always opens without waiting. Pass `delay={0}` where a
// tooltip should show right away.
const TOOLTIP_OPEN_DELAY = 700;
const TOOLTIP_CLOSE_DELAY = 100;

interface TooltipProps {
  disabled?: boolean;
  delay?: number;
  closeDelay?: number;
  isOpen?: boolean;
  onOpenChange?: (isOpen: boolean) => void;
}

export function Tooltip({
  children,
  disabled,
  delay = TOOLTIP_OPEN_DELAY,
  closeDelay = TOOLTIP_CLOSE_DELAY,
  isOpen,
  onOpenChange,
}: PropsWithChildren<TooltipProps>) {
  return (
    <TooltipTrigger
      delay={delay}
      closeDelay={closeDelay}
      isDisabled={disabled}
      isOpen={isOpen}
      onOpenChange={onOpenChange}
    >
      {children}
    </TooltipTrigger>
  );
}
