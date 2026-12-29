import type { CSSProperties } from 'react';
import { tv } from '@restate/util-styles';

const LEFT_CHEVRON =
  'M6.24846 7.69097C6.08657 7.92905 6 8.2103 6 8.49821V16.6582C6 16.9353 6.31282 17.0968 6.53876 16.9364L7.36274 16.3514C7.59072 16.1895 7.72616 15.9272 7.72616 15.6476V9.9758C7.72616 9.63762 8.10734 9.43989 8.3838 9.63467L11.6294 11.9213C11.7867 12.0322 11.7846 12.2662 11.6252 12.3741L10.5371 13.1113C10.139 13.381 10.0401 13.9249 10.3177 14.3175C10.5896 14.7021 11.1207 14.7956 11.5077 14.5272L13.2866 13.2931C13.6677 13.0287 13.8951 12.5943 13.8951 12.1304C13.8951 11.6756 13.6764 11.2484 13.3075 10.9825L8.03886 7.18448C7.46678 6.83496 6.72109 6.99592 6.34412 7.55029L6.24846 7.69097Z';
const RIGHT_CHEVRON =
  'M11.7368 7.36754C11.4632 7.75457 11.5526 8.28986 11.9373 8.56688L16.3686 11.7584C16.5951 11.9215 16.6007 12.2567 16.3798 12.4273L12.7092 15.2628C12.3383 15.5494 12.2632 16.0793 12.54 16.4576C12.8264 16.8489 13.3786 16.9282 13.7635 16.6333L18.1448 13.2769C18.5145 12.9937 18.7313 12.5544 18.7313 12.0887C18.7313 11.6067 18.4992 11.1542 18.1078 10.873L12.9458 7.16477C12.5564 6.88504 12.0137 6.97607 11.7368 7.36754Z';

const spinnerStyles = tv({
  base: 'relative block shrink-0',
  variants: {
    size: {
      xs: 'h-3 w-3',
      sm: 'h-3.5 w-3.5',
      md: 'h-4 w-4',
      lg: 'h-5 w-5',
    },
  },
  defaultVariants: {
    size: 'lg',
  },
});

const layerStyles = tv({
  base: 'absolute inset-0 h-full w-full',
  variants: {
    part: {
      logo: 'opacity-25',
      left: 'animate-logoRun [animation-delay:-0.6s] motion-reduce:animate-pulse',
      right:
        'animate-logoRun [animation-delay:-0.32s] motion-reduce:animate-pulse',
    },
  },
});

const LAYERS = [
  { part: 'logo', path: LEFT_CHEVRON + RIGHT_CHEVRON },
  { part: 'left', path: LEFT_CHEVRON },
  { part: 'right', path: RIGHT_CHEVRON },
] as const;

export interface SpinnerProps {
  size?: 'xs' | 'sm' | 'md' | 'lg';
  label?: string;
  className?: string;
  style?: CSSProperties;
}

export const Spinner = ({ size, label, className, style }: SpinnerProps) => (
  <span
    className={spinnerStyles({ size, className })}
    style={style}
    {...(label
      ? { role: 'status', 'aria-label': label }
      : { 'aria-hidden': true })}
  >
    {LAYERS.map(({ part, path }) => (
      <svg
        key={part}
        className={layerStyles({ part })}
        xmlns="http://www.w3.org/2000/svg"
        viewBox="6 5.634 12.732 12.732"
        fill="currentColor"
      >
        <path d={path} />
      </svg>
    ))}
  </span>
);
