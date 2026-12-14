import { PropsWithChildren, useCallback, useRef, useState } from 'react';
import { HoverOverlay } from './TooltipContent';
import { Copy } from '@restate/ui-copy';
import { formatDateTime, formatDateToISO } from '@restate/util-intl';
import { useTooltipWithHover } from './useTooltipWithHover';
import { tv } from '@restate/util-styles';

const styles = tv({
  base: 'max-w-full truncate rounded-xs underline decoration-faint decoration-dashed decoration-from-font underline-offset-[0.2em] hover:bg-tint hover:decoration-subtle hover:shadow-[-0.1em_0_var(--background-color-tint),0.1em_0_var(--background-color-tint)]',
});
export function DateTooltip({
  date,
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
          <div
            ref={contentRef}
            className="flex items-start gap-4 py-1 break-all **:text-xs **:text-inverse-secondary"
          >
            <DateTooltipDetails date={date} title={title} />
          </div>
        </HoverOverlay>
      )}
    </>
  );
}

interface DateTooltipDetailsProps {
  date: Date;
  title: string;
}

function DateTooltipDetails({ date, title }: DateTooltipDetailsProps) {
  return (
    <>
      <div className="flex flex-col items-start gap-1">
        <h6 className="mb-2 text-sm font-semibold text-inverse">{title}</h6>
        <div className="rounded-sm bg-inverse-muted px-1 font-mono">
          {formatDateTime(date, 'system')}
        </div>
        <div className="rounded-sm bg-inverse-muted px-1 font-mono">
          {formatDateTime(date, 'UTC')}
        </div>
      </div>
      <Copy
        copyText={formatDateToISO(date)}
        className="-m-1 -mt-0.5 rounded-xs bg-transparent p-1 hover:bg-inverse-emphasis pressed:bg-inverse-strong [&_svg]:h-3 [&_svg]:w-3 [&_svg]:text-inverse-secondary"
      />
    </>
  );
}
