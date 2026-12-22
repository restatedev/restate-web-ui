import { tv } from '@restate/util-styles';

export const issuePingStyles = tv({
  base: 'absolute h-full w-full animate-ping opacity-50',
  variants: {
    severity: {
      // `!` so descendant fill overrides (e.g. tabStyles' [&_svg]:fill-muted)
      // don't clobber the alert color when nested inside one.
      high: 'fill-danger-strong! text-danger-subtle',
      low: 'fill-warning-strong! text-warning-subtle',
    },
  },
});

export const issueIconFrameStyles = tv({
  base: 'relative inline-flex shrink-0',
  variants: {
    size: {
      xs: 'h-3 w-3',
      sm: 'h-3.5 w-3.5',
    },
  },
});

export const issueIconStyles = tv({
  base: 'relative h-full w-full',
  variants: {
    severity: { high: '', low: '' },
    surface: { default: '', inverse: '' },
  },
  compoundVariants: [
    {
      severity: 'high',
      surface: 'default',
      className: 'fill-danger-emphasis! text-danger',
    },
    {
      severity: 'low',
      surface: 'default',
      className: 'fill-warning-emphasis! text-warning',
    },
    {
      severity: 'high',
      surface: 'inverse',
      className: 'fill-danger-vivid/25! text-danger-subtle',
    },
    {
      severity: 'low',
      surface: 'inverse',
      className: 'fill-warning-vivid/25! text-warning-subtle',
    },
  ],
});

export const issueBannerStyles = tv({
  base: 'flex items-center gap-2 rounded-xl border border-inverse bg-inverse/90 px-3 py-1 text-xs text-inverse-secondary shadow-[inset_0_1px_0_0_var(--box-shadow-color-inverse-edge)] drop-shadow-xl backdrop-blur-3xl',
  variants: {
    interactive: {
      true: 'hover:bg-inverse-muted/90 pressed:bg-inverse',
      false: '',
    },
    elevated: {
      true: 'relative z-10',
      false: '',
    },
    full: {
      true: 'w-full',
      false: '',
    },
  },
  defaultVariants: {
    interactive: false,
    elevated: false,
    full: false,
  },
});

export const issueButtonStyles = tv({
  base: 'relative z-10 flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-xs font-medium',
  variants: {
    severity: {
      high: 'border-danger bg-danger-subtle text-danger',
      low: 'border-warning bg-warning-subtle text-warning',
    },
  },
  defaultVariants: {
    severity: 'low',
  },
});
