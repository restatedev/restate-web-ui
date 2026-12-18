import {
  Dropdown,
  DropdownTrigger,
  DropdownPopover,
  DropdownMenu,
  DropdownSection,
} from '@restate/ui-dropdown';
import { Icon, IconName } from '@restate/ui-icons';
import { Button } from '@restate/ui-button';
import { Spinner } from '@restate/ui-loading';
import { tv } from '@restate/util-styles';
import { ComponentProps, PropsWithChildren, ReactNode, useState } from 'react';

const menuTriggerStyles = tv({
  base: 'trigger flex items-center justify-center rounded-l-md rounded-r-md px-1 py-1 [font-size:inherit] [line-height:inherit] group-focus-within:z-2',
  variants: {
    toolbar: {
      true: '-ml-px w-7 rounded-r-lg py-0.5 pointer-coarse:w-11',
    },
    mini: {
      false: 'rounded-l-none',
      true: '',
      // Responsive: rounding is driven by splitClassName (full at md+,
      // standalone chevron below md).
      md: '',
    },
    variant: {
      primary: 'text-inverse-secondary',
      secondary: 'text-tertiary',
      icon: 'text-tertiary',
      destructive: 'text-inverse-secondary',
    },
  },
});

const styles = tv({
  base: 'group relative flex items-stretch overflow-visible text-xs',
  slots: {
    primary: '',
  },
  variants: {
    toolbar: {
      true: {
        base: 'shrink-0 text-0.5xs',
        primary: '[&>*]:rounded-r-none',
      },
    },
    mini: {
      true: {
        base: '[&:not([data-menu-open]):hover_.trigger]:rounded-l-none [&[data-menu-open]>.primary]:hidden',
        primary: 'primary contents',
      },
      false: { base: '', primary: 'contents' },
      // Responsive: behaves like the full button; the primary is hidden below
      // md by mainButtonStyles' own `md` variant, leaving just the chevron.
      md: { base: '', primary: 'contents' },
    },
  },
});

export function SplitButton({
  mini = true,
  size,
  className,
  children,
  menus,
  onSelect,
  variant = 'secondary',
  splitClassName,
  isPending = false,
}: PropsWithChildren<{
  mini?: boolean | 'md';
  size?: ComponentProps<typeof Button>['size'];
  className?: string;
  menus: ReactNode;
  onSelect?: (key: string) => void;
  variant?: ComponentProps<typeof Button>['variant'];
  splitClassName?: string;
  isPending?: boolean;
}>) {
  const toolbar = size === 'lg' && mini === false;
  const { base, primary } = styles({ mini, toolbar });
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isUsed, setIsUsed] = useState(mini !== true);
  const markUsed = isUsed ? undefined : () => setIsUsed(true);
  return (
    <div
      className={base({ className })}
      data-menu-open={isMenuOpen || undefined}
      onPointerEnter={markUsed}
      onFocus={markUsed}
    >
      {isUsed && <div className={primary()}>{children}</div>}
      <Dropdown onOpenChange={setIsMenuOpen}>
        <DropdownTrigger>
          <Button
            aria-label="Actions"
            variant={variant}
            size={size}
            disabled={isPending}
            className={menuTriggerStyles({
              mini,
              toolbar,
              className: splitClassName,
            })}
          >
            {isPending ? (
              <span role="status" aria-label="Action in progress">
                <Spinner className="h-[1em] w-[1em]" />
              </span>
            ) : (
              <Icon
                name={IconName.ChevronsUpDown}
                className="h-[1em] w-[1em]"
              />
            )}
          </Button>
        </DropdownTrigger>
        {(isUsed || isMenuOpen) && (
          <DropdownPopover>
            <DropdownSection title="Actions">
              <DropdownMenu onSelect={onSelect}>{menus}</DropdownMenu>
            </DropdownSection>
          </DropdownPopover>
        )}
      </Dropdown>
    </div>
  );
}
