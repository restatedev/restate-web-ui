import { type ReactNode, useRef } from 'react';
import { Icon, IconName } from '@restate/ui-icons';
import {
  HoverTooltip,
  TruncateMiddle,
  TruncateWithTooltip,
} from '@restate/ui-tooltip';
import { Link } from '@restate/ui-link';
import { Invocation } from '@restate/data-access-admin-api-spec';
import { tv } from '@restate/util-styles';
import { getSearchParams } from '@restate/util-panel';
import { useLocation } from 'react-router';
import { useRestateContext } from '@restate/features-restate-context';
import {
  Popover,
  PopoverContent,
  PopoverHoverTrigger,
} from '@restate/ui-popover';
import { InvocationPopoverContent } from './InvocationPopoverContent';

const styles = tv({
  base: 'relative font-mono text-tertiary',
  slots: {
    icon: 'mr-1.5 shrink-0 rounded-lg border bg-surface',
    text: '',
    container: 'inline-flex w-full items-center align-middle',
    link: "ml-0 rounded-full text-muted outline-offset-0 before:absolute before:inset-0 before:content-[''] hover:before:bg-tint-subtle pressed:before:bg-tint",
    linkIcon: 'shrink-0 text-current',
  },
  variants: {
    size: {
      sm: {
        base: 'text-xs',
        icon: 'h-4 w-4 rounded-sm border-none bg-transparent [&>svg]:p-px',
        text: 'text-2xs',
        link: 'before:rounded',
        container: '',
        linkIcon: 'h-3.5 w-3.5',
      },
      md: {
        base: 'text-2xs',
        icon: 'h-6 w-6 rounded-lg shadow-xs',
        text: 'text-2xs',
        link: 'before:rounded-lg',
        container: '',
        linkIcon: 'h-3.5 w-3.5',
      },
      default: {
        base: '',
        icon: 'h-6 w-6 rounded-lg shadow-xs',
        text: '',
        link: 'm-0.5 before:rounded-lg',
        container: 'p-px',
        linkIcon: 'h-4 w-4',
      },
      icon: {
        base: '',
        icon: 'mr-0 h-6 w-6 rounded-lg shadow-xs',
        text: 'w-0 text-2xs',
        link: 'absolute -inset-px m-0.5 rounded-lg before:pointer-events-none before:rounded-lg',
        container: 'p-px',
      },
    },
    isFit: {
      true: {
        icon: '@max-[10rem]/id:mr-1 @max-[10rem]/id:size-5 @max-[10rem]/id:rounded-md @max-[7rem]/id:hidden',
        link: '@max-[10rem]/id:m-0 @max-[10rem]/id:outline-none @max-[10rem]/id:before:outline-focus @max-[10rem]/id:focus-visible:before:outline-2',
        linkIcon: '@max-[10rem]/id:hidden',
      },
      false: {},
    },
  },
  defaultVariants: {
    size: 'default',
    isFit: false,
  },
});

const fitContainerStyles = tv({ base: '@container/id w-full min-w-0' });

const ID_TOOLTIP_OPEN_DELAY = 900;
const ID_TOOLTIP_CLOSE_DELAY = 250;

interface InvocationIdProps {
  id: Invocation['id'];
  className?: string;
  iconName?: IconName;
  size?: 'sm' | 'default' | 'icon' | 'md';
  isLive?: boolean;
  truncateInMiddle?: boolean;
  popover?: boolean;
  link?: boolean;
  title?: ReactNode;
  /** `fit` sizes the ID to its table cell: the tail always shows, the chevron hides and the icon shrinks below 10rem, and the icon hides below 7rem. */
  density?: 'default' | 'fit';
}

export function InvocationId({
  id,
  className,
  iconName = IconName.Invocation,
  size = 'default',
  truncateInMiddle = false,
  popover = true,
  link = true,
  title,
  density = 'default',
}: InvocationIdProps) {
  const isFit = density === 'fit';
  const linkRef = useRef<HTMLAnchorElement>(null);
  const {
    base,
    icon,
    text,
    link: linkStyle,
    container,
    linkIcon,
  } = styles({ size, isFit });

  const { baseUrl } = useRestateContext();
  const isIcon = size === 'icon';
  const location = useLocation();
  const hasPopover = popover;

  const linkElement = (
    <Link
      ref={linkRef}
      href={`${baseUrl}/invocations/${id}${getSearchParams(location.search)}`}
      aria-label={id}
      variant="secondary"
      className={linkStyle()}
    >
      {!isIcon && <Icon name={IconName.ChevronRight} className={linkIcon()} />}
    </Link>
  );

  const textClassName = text();
  const idContent = truncateInMiddle ? (
    <TruncateMiddle text={id} start={isFit ? 6 : undefined} />
  ) : (
    id
  );
  const idText = textClassName ? (
    <span className={textClassName}>{idContent}</span>
  ) : (
    idContent
  );

  const idElement = (
    <div className={base({ className })}>
      <div className={container({})}>
        <div className={icon()} data-invocation-icon>
          <Icon name={iconName} tone="muted" className="h-full w-full p-1" />
        </div>

        {!isIcon &&
          (hasPopover ? (
            <span className="min-w-0 truncate">{idText}</span>
          ) : (
            <TruncateWithTooltip
              copyText={id}
              triggerRef={link ? linkRef : undefined}
              tooltipContent={id}
              alwaysShow={truncateInMiddle}
              delay={ID_TOOLTIP_OPEN_DELAY}
              closeDelay={ID_TOOLTIP_CLOSE_DELAY}
            >
              {idText}
            </TruncateWithTooltip>
          ))}

        {link &&
          (isIcon && !hasPopover ? (
            <HoverTooltip content={id} offset={20} className="static">
              {linkElement}
            </HoverTooltip>
          ) : (
            linkElement
          ))}
      </div>
    </div>
  );

  const element = isFit ? (
    <div className={fitContainerStyles()}>{idElement}</div>
  ) : (
    idElement
  );

  if (hasPopover) {
    return (
      <Popover>
        <PopoverHoverTrigger>{element}</PopoverHoverTrigger>
        <PopoverContent
          placement="bottom"
          isNonModal
          className="w-[min(48rem,calc(100vw-1.5rem))]"
        >
          <InvocationPopoverContent id={id} title={title} />
        </PopoverContent>
      </Popover>
    );
  }
  return element;
}
