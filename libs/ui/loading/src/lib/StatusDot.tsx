import { Icon, IconName } from '@restate/ui-icons';
import { tv, type Intent } from '@restate/util-styles';

const styles = tv({
  slots: {
    base: 'relative',
    dot: 'absolute left-0 fill-current stroke-0',
    pulse: 'absolute left-0 animate-ping fill-current stroke-[4px] opacity-20',
  },
  variants: {
    size: {
      xs: {
        base: 'size-1.75',
        dot: 'top-0 size-1.75',
        pulse: 'top-0 size-1.75',
      },
      md: {
        base: 'h-3 w-3',
        dot: 'top-px h-3 w-3',
        pulse: 'top-px h-3 w-3',
      },
    },
    intent: {
      neutral: { base: 'text-subtle' },
      info: { base: 'text-info-subtle' },
      success: { base: 'text-success-subtle' },
      warning: { base: 'text-warning-subtle' },
      danger: { base: 'text-danger-subtle' },
      pending: { base: 'text-pending-subtle' },
    },
  },
  defaultVariants: {
    intent: 'neutral',
    size: 'md',
  },
});

export interface StatusDotProps {
  intent?: Intent;
  size?: 'xs' | 'md';
  pulse?: boolean;
  icon?: IconName;
  label?: string;
  className?: string;
}

export function StatusDot({
  intent = 'neutral',
  size = 'md',
  pulse = false,
  icon = IconName.Circle,
  label,
  className,
}: StatusDotProps) {
  const slots = styles({ intent, size });

  return (
    <div
      className={slots.base({ className })}
      {...(label
        ? { role: 'status', 'aria-label': label }
        : { 'aria-hidden': true })}
    >
      <Icon name={icon} className={slots.dot()} />
      {pulse && <Icon name={icon} className={slots.pulse()} />}
    </div>
  );
}
