import { ComponentProps, forwardRef, type PropsWithChildren } from 'react';
import { tv } from '@restate/util-styles';
import {
  PressEvent,
  Button as RACButton,
  composeRenderProps,
} from 'react-aria-components';
import { focusRing } from '@restate/ui-focus';
import { PressEvents } from 'react-aria';

export interface ButtonProps {
  'aria-busy'?: boolean;
  onClick?: (
    event: Omit<PressEvent, 'target'> & { target: HTMLButtonElement },
  ) => void;
  onKeyDown?: ComponentProps<typeof RACButton>['onKeyDown'];
  type?: 'button' | 'submit' | 'reset';
  name?: string;
  value?: string;
  disabled?: boolean;
  autoFocus?: boolean;
  variant?:
    | 'primary'
    | 'secondary'
    | 'destructive'
    | 'icon'
    | 'ghost'
    | 'floating'
    | 'frosted';
  size?: ButtonSize;
  className?: string;
  form?: string;
  slot?: string;
}

export type ButtonSize = '2xs' | 'xs' | 'sm' | 'md' | 'lg';

export const buttonStyles = tv({
  extend: focusRing,
  base: 'rounded-xl border border-tint px-5 py-2 text-center text-sm shadow-xs',
  variants: {
    variant: {
      primary:
        'bg-linear-to-b from-accent/90 to-accent text-inverse shadow-[inset_0_1px_0_0_--theme(--box-shadow-color-highlight/20%)] drop-shadow-xs hover:from-accent-hover hover:to-accent-hover hover:shadow-none disabled:shadow-none disabled:drop-shadow-none pressed:from-accent-pressed pressed:to-accent-pressed pressed:shadow-none',
      secondary:
        'bg-raised text-primary hover:wash-tint pressed:wash-tint-strong',
      destructive:
        'bg-linear-to-b from-danger/95 to-danger text-inverse shadow-[inset_0_1px_0_0_--theme(--box-shadow-color-highlight/15%)] drop-shadow-xs hover:from-danger-hover hover:to-danger-hover hover:shadow-none pressed:from-danger-pressed pressed:to-danger-pressed pressed:shadow-none',
      icon: 'flex items-center justify-center border-0 p-1 text-tertiary shadow-none hover:bg-tint disabled:bg-transparent pressed:bg-tint-strong',
      ghost:
        'flex h-6 items-center gap-1 rounded-md border-0 px-1.5 py-0 text-xs text-muted shadow-none hover:bg-tint hover:text-secondary pressed:bg-tint-strong',
      floating:
        'flex items-center gap-1.5 rounded-full bg-surface/80 py-1.5 pr-4 pl-3 text-secondary shadow-lg shadow-default/5 backdrop-blur-xl backdrop-saturate-200 hover:wash-tint pressed:scale-95 pressed:wash-tint-strong pressed:shadow-xs',
      frosted:
        'flex h-8.5 items-center border-tint-subtle bg-surface/70 text-muted transition-colors duration-200 hover:bg-surface hover:text-secondary pressed:bg-muted',
    },
    size: {
      '2xs': '',
      xs: '',
      sm: '',
      md: '',
      lg: '',
    },
    isDisabled: {
      true: 'border-tint-subtle bg-muted bg-none text-subtle',
    },
  },
  compoundVariants: [
    {
      variant: 'ghost',
      size: 'xs',
      className: 'text-2xs',
    },
    {
      variant: 'ghost',
      isDisabled: true,
      className: 'bg-transparent',
    },
    {
      variant: ['primary', 'secondary', 'destructive'],
      size: 'xs',
      className: 'rounded-lg px-3 py-1 text-xs',
    },
    {
      variant: ['primary', 'secondary', 'destructive'],
      size: 'sm',
      className: 'rounded-lg px-3 py-1.5 text-sm',
    },
    {
      variant: ['primary', 'secondary', 'destructive'],
      size: 'lg',
      className:
        'inline-flex min-h-(--toolbar-control-height) items-center justify-center gap-1.5 rounded-lg px-2.5 py-1 text-0.5xs enabled:cursor-pointer',
    },
    {
      variant: 'floating',
      size: 'xs',
      className: 'py-1 pr-3 pl-2.5 text-0.5xs',
    },
    {
      variant: 'icon',
      size: '2xs',
      className: 'h-4.5 w-4.5 shrink-0 rounded-md p-0',
    },
    {
      variant: 'icon',
      size: 'xs',
      className: 'h-5 w-5 shrink-0 rounded-md p-0',
    },
    {
      variant: 'icon',
      size: 'sm',
      className: 'h-6.5 w-6.5 shrink-0 rounded-lg p-0',
    },
    {
      variant: 'icon',
      size: 'md',
      className: 'h-7 w-7 shrink-0 rounded-lg p-0',
    },
    {
      variant: ['icon', 'ghost'],
      size: 'lg',
      className:
        'h-(--toolbar-control-height) shrink-0 rounded-lg enabled:cursor-pointer enabled:hover:text-primary aria-expanded:bg-tint aria-expanded:text-primary',
    },
    {
      variant: 'icon',
      size: 'lg',
      className: 'w-(--toolbar-control-height) p-0',
    },
    {
      variant: 'ghost',
      size: 'lg',
      className:
        'min-w-(--toolbar-control-height) justify-center gap-1.5 px-2 text-0.5xs text-secondary disabled:text-subtle',
    },
  ],
  defaultVariants: {
    variant: 'primary',
  },
});

const styles = tv({
  extend: buttonStyles,
  base: 'cursor-default',
});

export const Button = forwardRef<
  HTMLButtonElement,
  PropsWithChildren<ButtonProps>
>(({ variant, size, onClick, disabled, ...props }, ref) => {
  return (
    <RACButton
      {...props}
      ref={ref}
      render={
        props['aria-busy'] === undefined
          ? undefined
          : (buttonProps) => (
              <button {...buttonProps} aria-busy={props['aria-busy']} />
            )
      }
      isDisabled={disabled}
      onPress={onClick as PressEvents['onPress']}
      className={composeRenderProps(props.className, (className, renderProps) =>
        styles({ ...renderProps, variant, size, className }),
      )}
    />
  );
});
