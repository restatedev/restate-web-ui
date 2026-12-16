import {
  Children,
  createContext,
  PropsWithChildren,
  useContext,
  type ReactNode,
} from 'react';
import { Link } from '@restate/ui-link';
import { TruncateMiddle, TruncateTooltipTrigger } from '@restate/ui-tooltip';
import { tv } from '@restate/util-styles';

type ChipEdge = 'straight' | 'angled';

export type ChipGroupVariant = 'default' | 'header';
export type ChipGroupDensity = 'default' | 'compact' | 'tight' | 'fit';
export type ChipSize = 'sm' | 'md' | 'lg';

const SHAPED_BORDER = [
  'h-(--chip-height) p-px',
  '[background:linear-gradient(var(--chip-border-color)_0_0),var(--chip-border-base,transparent)]',
  '[--chip-inner-radius:calc(var(--chip-radius)-1px)]',
  '[clip-path:var(--chip-clip)]',
  '[box-shadow:var(--chip-border-shadow,inset_0_-1px_1px_--theme(--box-shadow-color-default/6%))]',
];

const SHAPED_SEAM = [
  '[&>[data-chip-segment]:not(:first-child)]:-ml-1',
  '[&>[data-chip-segment]:not(:first-child)]:before:pointer-events-none',
  '[&>[data-chip-segment]:not(:first-child)]:before:absolute',
  '[&>[data-chip-segment]:not(:first-child)]:before:inset-y-0',
  '[&>[data-chip-segment]:not(:first-child)]:before:left-0',
  '[&>[data-chip-segment]:not(:first-child)]:before:z-1',
  '[&>[data-chip-segment]:not(:first-child)]:before:w-1',
  '[&>[data-chip-segment]:not(:first-child)]:before:bg-(--chip-seam-color)',
  '[&>[data-chip-segment]:not(:first-child)]:before:[clip-path:polygon(75%_0,100%_0,25%_100%,0_100%)]',
  '[&>[data-chip-segment]:not(:first-child)]:before:content-[""]',
];

const CLIP_ROOT = '[clip-path:var(--chip-inner-clip)]';
const SHAPED_ROOT = [CLIP_ROOT, 'h-full'];
const CLIP_LINK = 'before:[clip-path:var(--chip-clip)]';

const CLIP_LEFT_SHARP = [
  '[--chip-clip:polygon(var(--chip-slope)_0,100%_0,100%_100%,0_100%)]',
  '[--chip-inner-clip:polygon(var(--chip-slope)_0,100%_0,100%_100%,0_100%)]',
];
const CLIP_LEFT_ROUNDED = [
  'supports-[clip-path:shape(from_0_0,close)]:[--chip-clip:shape(from_calc(var(--chip-slope)+3px)_0,line_to_calc(100%-var(--chip-radius))_0,curve_to_100%_var(--chip-radius)_with_100%_0,line_to_100%_calc(100%-var(--chip-radius)),curve_to_calc(100%-var(--chip-radius))_100%_with_100%_100%,line_to_3px_100%,curve_to_0.84px_calc(100%-2.88px)_with_0_100%,line_to_calc(var(--chip-slope)-0.84px)_2.88px,curve_to_calc(var(--chip-slope)+3px)_0_with_var(--chip-slope)_0,close)]!',
  'supports-[clip-path:shape(from_0_0,close)]:[--chip-inner-clip:shape(from_calc(var(--chip-slope)+3px)_0,line_to_calc(100%-var(--chip-inner-radius))_0,curve_to_100%_var(--chip-inner-radius)_with_100%_0,line_to_100%_calc(100%-var(--chip-inner-radius)),curve_to_calc(100%-var(--chip-inner-radius))_100%_with_100%_100%,line_to_3px_100%,curve_to_0.84px_calc(100%-2.88px)_with_0_100%,line_to_calc(var(--chip-slope)-0.84px)_2.88px,curve_to_calc(var(--chip-slope)+3px)_0_with_var(--chip-slope)_0,close)]!',
];

const CLIP_RIGHT_SHARP = [
  '[--chip-clip:polygon(0_0,100%_0,calc(100%-var(--chip-slope))_100%,0_100%)]',
  '[--chip-inner-clip:polygon(0_0,100%_0,calc(100%-var(--chip-slope))_100%,0_100%)]',
];
const CLIP_RIGHT_ROUNDED = [
  'supports-[clip-path:shape(from_0_0,close)]:[--chip-clip:shape(from_var(--chip-radius)_0,line_to_calc(100%-3px)_0,curve_to_calc(100%-0.84px)_2.88px_with_100%_0,line_to_calc(100%-var(--chip-slope)+0.84px)_calc(100%-2.88px),curve_to_calc(100%-var(--chip-slope)-3px)_100%_with_calc(100%-var(--chip-slope))_100%,line_to_var(--chip-radius)_100%,curve_to_0_calc(100%-var(--chip-radius))_with_0_100%,line_to_0_var(--chip-radius),curve_to_var(--chip-radius)_0_with_0_0,close)]!',
  'supports-[clip-path:shape(from_0_0,close)]:[--chip-inner-clip:shape(from_var(--chip-inner-radius)_0,line_to_calc(100%-3px)_0,curve_to_calc(100%-0.84px)_2.88px_with_100%_0,line_to_calc(100%-var(--chip-slope)+0.84px)_calc(100%-2.88px),curve_to_calc(100%-var(--chip-slope)-3px)_100%_with_calc(100%-var(--chip-slope))_100%,line_to_var(--chip-inner-radius)_100%,curve_to_0_calc(100%-var(--chip-inner-radius))_with_0_100%,line_to_0_var(--chip-inner-radius),curve_to_var(--chip-inner-radius)_0_with_0_0,close)]!',
];

const CLIP_BOTH_SHARP = [
  '[--chip-clip:polygon(var(--chip-slope)_0,100%_0,calc(100%-var(--chip-slope))_100%,0_100%)]',
  '[--chip-inner-clip:polygon(var(--chip-slope)_0,100%_0,calc(100%-var(--chip-slope))_100%,0_100%)]',
];
const CLIP_BOTH_ROUNDED = [
  'supports-[clip-path:shape(from_0_0,close)]:[--chip-clip:shape(from_calc(var(--chip-slope)+3px)_0,line_to_calc(100%-3px)_0,curve_to_calc(100%-0.84px)_2.88px_with_100%_0,line_to_calc(100%-var(--chip-slope)+0.84px)_calc(100%-2.88px),curve_to_calc(100%-var(--chip-slope)-3px)_100%_with_calc(100%-var(--chip-slope))_100%,line_to_3px_100%,curve_to_0.84px_calc(100%-2.88px)_with_0_100%,line_to_calc(var(--chip-slope)-0.84px)_2.88px,curve_to_calc(var(--chip-slope)+3px)_0_with_var(--chip-slope)_0,close)]!',
  'supports-[clip-path:shape(from_0_0,close)]:[--chip-inner-clip:shape(from_calc(var(--chip-slope)+3px)_0,line_to_calc(100%-3px)_0,curve_to_calc(100%-0.84px)_2.88px_with_100%_0,line_to_calc(100%-var(--chip-slope)+0.84px)_calc(100%-2.88px),curve_to_calc(100%-var(--chip-slope)-3px)_100%_with_calc(100%-var(--chip-slope))_100%,line_to_3px_100%,curve_to_0.84px_calc(100%-2.88px)_with_0_100%,line_to_calc(var(--chip-slope)-0.84px)_2.88px,curve_to_calc(var(--chip-slope)+3px)_0_with_var(--chip-slope)_0,close)]!',
];

const styles = tv({
  slots: {
    outer:
      'group/chip relative inline-flex max-w-full min-w-0 [--chip-border-color:var(--border-color-default)] [--chip-inner-radius:var(--chip-radius)] [--chip-inset:1px] [--chip-radius:0.5rem] [--chip-seam-color:var(--border-color-default)]',
    root: [
      'relative z-1 inline-flex h-(--chip-height) max-w-full min-w-0 items-stretch bg-raised text-xs font-medium text-tertiary transition-all',
      SHAPED_SEAM,
      '[&>[data-chip-segment]:not(:last-child)>[data-chip-segment-inner]]:[clip-path:polygon(0_0,100%_0,calc(100%-4px)_100%,0_100%)]',
      '[&>[data-chip-segment]:not(:first-child)>[data-chip-segment-inner]]:[clip-path:polygon(4px_0,100%_0,100%_100%,0_100%)]',
      '[&>[data-chip-segment]:not(:first-child):not(:last-child)>[data-chip-segment-inner]]:[clip-path:polygon(4px_0,100%_0,calc(100%-4px)_100%,0_100%)]',
    ],
    link: 'absolute inset-0 z-2 no-underline outline-offset-0 before:pointer-events-none before:absolute before:inset-0 before:content-[""] hover:before:bg-tint-subtle pressed:before:bg-tint',
  },
  variants: {
    variant: {
      default: {},
      tab: {},
    },
    left: {
      straight: {
        root: 'rounded-l-[var(--chip-inner-radius)] [&>[data-chip-segment]:first-child]:ml-(--chip-inset) [&>[data-chip-segment]:first-child>[data-chip-segment-inner]]:rounded-l-[calc(var(--chip-inner-radius)-var(--chip-inset))]',
        link: 'rounded-l-(--chip-radius) before:rounded-l-(--chip-radius)',
      },
      angled: {
        root: 'rounded-l-[3px] [&>[data-chip-segment]:first-child>[data-chip-segment-inner]]:rounded-bl-[3px]',
        link: 'rounded-l-[3px] before:rounded-l-[3px]',
      },
    },
    right: {
      straight: {
        root: 'rounded-r-[var(--chip-inner-radius)] [&>[data-chip-segment]:last-child]:mr-(--chip-inset) [&>[data-chip-segment]:last-child>[data-chip-segment-inner]]:rounded-r-[calc(var(--chip-inner-radius)-var(--chip-inset))]',
        link: 'rounded-r-(--chip-radius) before:rounded-r-(--chip-radius)',
      },
      angled: {
        root: 'rounded-r-[3px] [&>[data-chip-segment]:last-child>[data-chip-segment-inner]]:rounded-tr-[3px]',
        link: 'rounded-r-[3px] before:rounded-r-[3px]',
      },
    },
    fitLeft: {
      none: {},
      straight: { outer: '[--chip-pl:calc(var(--chip-gap)-2px)]' },
      angled: {
        outer: '[--chip-pl:calc(var(--chip-gap)-1px+var(--chip-slope)/2)]',
      },
    },
    fitRight: {
      none: {},
      straight: { outer: '[--chip-pr:calc(var(--chip-gap)-2px)]' },
      angled: {
        outer: '[--chip-pr:calc(var(--chip-gap)-1px+var(--chip-slope)/2)]',
      },
    },
    size: {
      sm: {
        outer:
          '[--chip-height:var(--chip-height-sm,1.25rem)] [--chip-slope:5px]',
      },
      md: {
        outer: '[--chip-height:1.5rem] [--chip-slope:6px]',
      },
      lg: {
        outer: '[--chip-height:1.625rem] [--chip-slope:6.5px]',
      },
    },
  },
  compoundVariants: [
    {
      left: 'straight',
      right: 'straight',
      class: {
        root: 'shadow-xs ring-1 ring-default ring-inset [:where([data-chip]):has([data-pressed=true])_&]:shadow-none',
      },
    },
    {
      left: 'angled',
      right: 'straight',
      class: {
        outer: [SHAPED_BORDER, CLIP_LEFT_SHARP, CLIP_LEFT_ROUNDED],
        root: SHAPED_ROOT,
        link: CLIP_LINK,
      },
    },
    {
      left: 'straight',
      right: 'angled',
      class: {
        outer: [SHAPED_BORDER, CLIP_RIGHT_SHARP, CLIP_RIGHT_ROUNDED],
        root: SHAPED_ROOT,
        link: CLIP_LINK,
      },
    },
    {
      left: 'angled',
      right: 'angled',
      class: {
        outer: [SHAPED_BORDER, CLIP_BOTH_SHARP, CLIP_BOTH_ROUNDED],
        root: SHAPED_ROOT,
        link: CLIP_LINK,
      },
    },
    {
      variant: 'tab',
      class: {
        outer:
          '[--chip-height:1.6875rem] [--chip-radius:0.625rem] max-md:[--chip-height:2.25rem]',
        root: 'shadow-none md:rounded-b-none',
      },
    },
  ],
  defaultVariants: {
    variant: 'default',
    left: 'straight',
    right: 'straight',
    size: 'md',
    fitLeft: 'none',
    fitRight: 'none',
  },
});

const segmentStyles = tv({
  slots: {
    wrap: 'relative my-(--chip-inset) flex max-w-full min-w-0 items-stretch',
    inner: 'flex min-w-0 flex-auto items-center gap-1 truncate px-2.5',
  },
  variants: {
    tone: {
      inherit: {},
      raised: { inner: 'bg-raised' },
      subtle: { inner: 'bg-(--raised-subtle)' },
      muted: { inner: 'bg-(--raised-muted)' },
    },
    isFit: {
      true: { wrap: 'flex-1', inner: 'pr-0 pl-(--chip-pl)' },
      false: {},
    },
  },
  defaultVariants: { tone: 'inherit', isFit: false },
});

const textStyles = tv({
  base: 'block min-w-0 whitespace-nowrap',
  variants: {
    isFit: {
      true: 'pr-(--chip-pr)',
      false: '',
    },
    fade: {
      true: '',
      false: 'truncate',
    },
  },
  compoundVariants: [
    {
      isFit: true,
      fade: true,
      class:
        'overflow-hidden [mask-image:linear-gradient(to_right,#000_calc(100%-var(--chip-pr)),transparent)]',
    },
    {
      isFit: false,
      fade: true,
      class: 'truncate',
    },
  ],
  defaultVariants: { isFit: false, fade: true },
});

export type ChipSegmentTone = 'inherit' | 'raised' | 'subtle' | 'muted';

const SMALL_GROUP = [
  '[&_[data-chip]]:[--chip-height:var(--chip-height-sm,1.25rem)] [&_[data-chip]]:[--chip-slope:4px]',
  '[&>:not(:first-child)]:-ml-[2px]',
];

const groupStyles = tv({
  base: 'inline-flex max-w-full min-w-0 gap-x-0 rounded-lg transition-none hover:brightness-100 pressed:brightness-100 [&_[data-chip-root]]:transition-none [&_[data-chip]]:transition-none',
  variants: {
    variant: {
      default: '',
      header: [
        'mix-blend-tone [--chip-border-color:var(--raised-on-tint-border)] [--text-color-muted:var(--raised-text-muted)] [--text-color-subtle:var(--raised-text-subtle)] [--text-color-tertiary:var(--raised-text)]',
        '[&_[data-chip]]:[--chip-height:1.75rem] [&_[data-chip]]:[--chip-inset:2px] [&_[data-chip]]:[--chip-radius:0.625rem] [&_[data-chip]]:[--chip-slope:5px]',
        '[&_[data-chip-root]]:text-sm',
        '[&>[data-chip]:not(:first-child)]:-ml-px [&>a:not(:first-child)]:-ml-px',
      ],
    },
    density: {
      default: '',
      tight: SMALL_GROUP,
      compact: [
        '[&_[data-chip]]:[--chip-height:1.5rem] [&_[data-chip]]:[--chip-slope:5px]',
        '[&>[data-chip]:not(:first-child)]:-ml-0.5 [&>a:not(:first-child)]:-ml-0.5',
      ],
      fit: [
        ...SMALL_GROUP,
        '@container/chips flex w-full [&_[data-chip]]:[--chip-gap:8px]',
        '@max-[16rem]/chips:[&_[data-chip]]:[--chip-gap:7.5px]',
        '@max-[11rem]/chips:[&_[data-chip]]:[--chip-gap:7px]',
      ],
    },
    isLink: {
      true: 'no-underline',
    },
  },
  defaultVariants: {
    variant: 'default',
    density: 'default',
  },
});

export interface ChipGroupProps extends PropsWithChildren {
  className?: string;
  variant?: ChipGroupVariant;
  density?: ChipGroupDensity;
  href?: string;
  'aria-label'?: string;
}

const ChipFitContext = createContext(false);

export function ChipGroup({
  children,
  className,
  variant,
  density,
  href,
  'aria-label': ariaLabel,
}: ChipGroupProps) {
  const groupClassName = groupStyles({
    variant,
    density,
    isLink: Boolean(href),
    className,
  });

  const group = href ? (
    <Link
      href={href}
      aria-label={ariaLabel}
      variant="secondary"
      className={groupClassName}
      data-chip-group
    >
      {children}
    </Link>
  ) : (
    <span className={groupClassName} data-chip-group>
      {children}
    </span>
  );

  return (
    <ChipFitContext.Provider value={density === 'fit'}>
      {group}
    </ChipFitContext.Provider>
  );
}

export function ChipSegment({
  className,
  children,
  tone,
}: PropsWithChildren<{ className?: string; tone?: ChipSegmentTone }>) {
  const isFit = useContext(ChipFitContext);
  const { wrap, inner } = segmentStyles({ tone, isFit });
  return (
    <div data-chip-segment className={wrap()}>
      <div data-chip-segment-inner className={inner({ className })}>
        {Children.map(children, (child) =>
          typeof child === 'string' || typeof child === 'number' ? (
            isFit ? (
              <ChipText>{child}</ChipText>
            ) : (
              <span className="min-w-0 truncate">{child}</span>
            )
          ) : (
            child
          ),
        )}
      </div>
    </div>
  );
}

export function Chip({
  children,
  className,
  containerClassName,
  variant,
  left,
  right,
  size,
  href,
  overlay,
  'aria-label': ariaLabel,
}: PropsWithChildren<{
  className?: string;
  containerClassName?: string;
  variant?: 'default' | 'tab';
  left?: ChipEdge;
  right?: ChipEdge;
  size?: ChipSize;
  href?: string;
  overlay?: ReactNode;
  'aria-label'?: string;
}>) {
  const isFit = useContext(ChipFitContext);
  const { outer, root, link } = styles({
    variant,
    left,
    right,
    size,
    fitLeft: isFit ? (left ?? 'straight') : 'none',
    fitRight: isFit ? (right ?? 'straight') : 'none',
  });
  return (
    <div className={outer({ className: containerClassName })} data-chip>
      <div className={root({ className })} data-chip-root>
        {children}
      </div>
      {href && (
        <Link
          href={href}
          aria-label={ariaLabel}
          variant="secondary"
          className={link()}
        />
      )}
      {!href && overlay && (
        <span
          data-chip-overlay
          className={link({
            className:
              'has-[[data-pressed]]:before:bg-tint [&>button]:absolute [&>button]:inset-0',
          })}
        >
          {overlay}
        </span>
      )}
    </div>
  );
}

export interface ChipTextProps {
  className?: string;
  /**
   * In a `density="fit"` group, cut long text with a short fade inside the
   * segment's end padding instead of an ellipsis. Turn it off for text that
   * truncates itself, such as a `TruncateMiddle` key.
   */
  fade?: boolean;
}

export function ChipText({
  children,
  className,
  fade = true,
}: PropsWithChildren<ChipTextProps>) {
  const isFit = useContext(ChipFitContext);
  return (
    <span data-chip-text className={textStyles({ isFit, fade, className })}>
      {children}
    </span>
  );
}

const SHORT_KEY_LENGTH = 13;
const KEY_START = 4;
const KEY_END = 5;

export function isShortChipKey(value = '') {
  return value.length <= SHORT_KEY_LENGTH;
}

export interface ChipKeyTextProps {
  value?: string;
  cut?: 'middle' | 'end';
}

export function ChipKeyText({ value, cut = 'middle' }: ChipKeyTextProps) {
  return cut === 'end' || isShortChipKey(value) ? (
    <TruncateTooltipTrigger>{value || <>&nbsp;</>}</TruncateTooltipTrigger>
  ) : (
    <ChipText fade={false}>
      <TruncateMiddle text={value ?? ''} start={KEY_START} end={KEY_END} />
    </ChipText>
  );
}
