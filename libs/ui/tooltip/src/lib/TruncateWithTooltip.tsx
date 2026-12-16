import {
  ComponentProps,
  forwardRef,
  PropsWithChildren,
  ReactNode,
  RefObject,
  useCallback,
  useRef,
  useState,
} from 'react';
import { HoverOverlay, type TooltipContent } from './TooltipContent';
import { Copy } from '@restate/ui-copy';
import { useTooltipWithHover } from './useTooltipWithHover';
import { tv } from '@restate/util-styles';

const triggerStyles = tv({
  base: 'block max-w-full text-ellipsis whitespace-nowrap',
  variants: {
    overflowVisible: {
      true: 'overflow-visible',
      false: 'overflow-hidden',
    },
  },
  defaultVariants: {
    overflowVisible: false,
  },
});

export const TruncateTooltipTrigger = forwardRef<
  HTMLElement,
  PropsWithChildren<{ overflowVisible?: boolean }>
>(({ children, overflowVisible }, ref) => {
  return (
    <span className={triggerStyles({ overflowVisible })}>
      <span data-truncate-tooltip="true" ref={ref}>
        {children}
      </span>
    </span>
  );
});

const contentStyles = tv({
  base: 'self-center',
  variants: {
    size: {
      sm: '',
      lg: 'whitespace-pre',
      default: '',
    },
  },
  defaultVariants: {
    size: 'default',
  },
});

const tooltipContentStyles = tv({
  base: 'flex items-start gap-4 whitespace-pre-wrap **:text-xs **:text-inverse-secondary',
});
const TRUNCATE_TOOLTIP_OPEN_DELAY = 900;
const TRUNCATE_TOOLTIP_CLOSE_DELAY = 250;

export function TruncateWithTooltip({
  children,
  copyText: copyTextProp,
  triggerRef: propTriggerRef,
  tooltipContent = children,
  hideCopy,
  size = 'sm',
  className,
  containerClassName,
  alwaysShow,
  overflowVisible,
  delay = TRUNCATE_TOOLTIP_OPEN_DELAY,
  closeDelay = TRUNCATE_TOOLTIP_CLOSE_DELAY,
}: PropsWithChildren<{
  copyText?: string;
  triggerRef?: RefObject<HTMLElement | null>;
  tooltipContent?: ReactNode;
  hideCopy?: boolean;
  size?: ComponentProps<typeof TooltipContent>['size'];
  className?: string;
  containerClassName?: string;
  // Bypass the truncation check and always open on hover. Use when the
  // visible text is already shortened by the caller (so the CSS clip never
  // fires) but the tooltip should still appear.
  alwaysShow?: boolean;
  overflowVisible?: boolean;
  delay?: number;
  closeDelay?: number;
}>) {
  const triggerRef = useRef<HTMLElement>(null);
  const containerRef = useRef<HTMLElement>(null);
  const tooltipHoverRef = useRef<HTMLDivElement>(null);
  const [isOpen, setIsOpen] = useState<boolean>();
  const open = useCallback(() => {
    setIsOpen(true);
  }, []);
  const close = useCallback(() => {
    setIsOpen((current) => (current === undefined ? undefined : false));
  }, []);

  const shouldDisplayTooltip = useCallback(() => {
    if (alwaysShow) return true;
    const triggers = containerRef.current?.querySelectorAll(
      '[data-truncate-tooltip=true]',
    );
    if (triggers) {
      return Array.from(triggers).some((el) => {
        const containerWidth =
          el.parentElement?.getBoundingClientRect().width ?? 0;
        const textWidth = el?.getBoundingClientRect().width ?? 0;
        return containerWidth < textWidth;
      });
    }
    return false;
  }, [alwaysShow]);

  useTooltipWithHover({
    shouldDisplayTooltip,
    open,
    close,
    triggerRef: propTriggerRef ?? containerRef,
    contentRef: tooltipHoverRef,
    delay,
    closeDelay,
  });

  return (
    <>
      <span
        className={triggerStyles({
          overflowVisible,
          className: containerClassName,
        })}
        ref={containerRef}
      >
        <span data-truncate-tooltip="true" ref={triggerRef}>
          {children}
        </span>
      </span>
      {isOpen !== undefined && (
        <HoverOverlay
          isOpen={isOpen}
          onOpenChange={setIsOpen}
          size={size}
          offset={5}
          triggerRef={containerRef}
        >
          <div
            className={tooltipContentStyles({ className })}
            ref={tooltipHoverRef}
          >
            <div className={contentStyles({ size })}>{tooltipContent}</div>
            {!hideCopy && (
              <Copy
                copyText={copyTextProp ?? triggerRef.current?.textContent ?? ''}
                className="sticky top-0 right-0 translate-x-1 rounded-xs bg-inverse/90 p-1 hover:bg-inverse-emphasis pressed:bg-inverse-strong [&_svg]:h-3 [&_svg]:w-3 [&_svg]:text-inverse-secondary"
              />
            )}
          </div>
        </HoverOverlay>
      )}
    </>
  );
}
