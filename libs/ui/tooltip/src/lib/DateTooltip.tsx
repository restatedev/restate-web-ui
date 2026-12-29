import { PropsWithChildren, useCallback, useRef, useState } from 'react';
import { HoverOverlay } from './TooltipContent';
import { TimeDetails } from './TimeDetails';
import { useTooltipWithHover } from './useTooltipWithHover';
import { tv } from '@restate/util-styles';

const styles = tv({
  base: 'max-w-full truncate rounded-xs underline decoration-faint decoration-dashed decoration-from-font underline-offset-[0.2em] hover:bg-tint hover:decoration-subtle hover:shadow-[-0.1em_0_var(--background-color-tint),0.1em_0_var(--background-color-tint)]',
});
export function DateTooltip({
  date,
  end,
  children,
  title,
  className,
}: PropsWithChildren<DateTooltipDetailsProps & { className?: string }>) {
  const triggerRef = useRef<HTMLElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);

  const [isOpen, setIsOpen] = useState<boolean>();
  const open = useCallback(() => {
    setIsOpen(true);
  }, []);
  const close = useCallback(() => {
    setIsOpen((current) => (current === undefined ? undefined : false));
  }, []);

  useTooltipWithHover({
    open,
    close,
    triggerRef,
    contentRef,
  });

  return (
    <>
      <span ref={triggerRef} className={styles({ className })}>
        {children}
      </span>
      {isOpen !== undefined && (
        <HoverOverlay
          isOpen={isOpen}
          onOpenChange={setIsOpen}
          size="sm"
          offset={5}
          triggerRef={triggerRef}
        >
          <div ref={contentRef}>
            <TimeDetails
              title={title}
              start={date}
              end={end}
              hasUtc
              hasDuration={false}
              isCopyable
            />
          </div>
        </HoverOverlay>
      )}
    </>
  );
}

interface DateTooltipDetailsProps {
  date: Date;
  end?: Date;
  title: string;
}
