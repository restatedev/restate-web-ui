import { HOVER_OPEN_DELAY } from '@restate/util-styles';
import { PropsWithChildren } from 'react';
import { TooltipTrigger } from 'react-aria-components';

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
  delay = HOVER_OPEN_DELAY,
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
