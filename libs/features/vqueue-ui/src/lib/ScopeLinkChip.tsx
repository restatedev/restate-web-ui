import type { ComponentProps } from 'react';
import { Chip } from '@restate/ui-chip';
import { tv } from '@restate/util-styles';
import { ScopeLink } from './ScopeLink';
import type { ScopeLinkFrom } from './useScopeLink';

const styles = tv({
  variants: {
    isLink: {
      true: 'group-hover/chip:text-primary group-hover/chip:[&_[data-chip-segment-inner]]:bg-[color-mix(in_oklab,var(--text-color-scope)_14%,var(--raised-scope))]',
    },
  },
});

export interface ScopeLinkChipProps extends Omit<
  ComponentProps<typeof Chip>,
  'href' | 'aria-label'
> {
  scope?: string;
  linkFrom?: ScopeLinkFrom;
}

export function ScopeLinkChip({
  scope,
  linkFrom,
  className,
  ...props
}: ScopeLinkChipProps) {
  return (
    <ScopeLink scope={scope} from={linkFrom}>
      {(href) => (
        <Chip
          {...props}
          className={styles({ isLink: Boolean(href), className })}
          href={href}
          aria-label={href && `Show only scope ${scope}`}
        />
      )}
    </ScopeLink>
  );
}
