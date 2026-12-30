import { ChipGroup, type ChipGroupProps } from '@restate/ui-chip';
import { tv } from '@restate/util-styles';
import { Scope } from './Scope';
import { ScopeLink } from './ScopeLink';

const styles = tv({
  slots: {
    group: '',
    target: '',
  },
  variants: {
    isTight: {
      true: {
        group:
          'inline-grid auto-cols-[minmax(0,max-content)] grid-flow-col [&>*]:max-w-none!',
        target: 'col-span-2 grid-cols-subgrid',
      },
    },
  },
});

export interface ScopedChipGroupProps extends ChipGroupProps {
  scope?: string;
  scopeClassName?: string;
}

export function ScopedChipGroup({
  scope,
  scopeClassName,
  children,
  className,
  href,
  'aria-label': ariaLabel,
  ...props
}: ScopedChipGroupProps) {
  const { group, target } = styles({ isTight: props.density === 'tight' });
  const scopeChip = (
    <Scope
      value={scope}
      className={scopeClassName}
      relationship="target"
      linkFrom="list"
    />
  );

  return (
    <ScopeLink scope={scope} from="list">
      {(scopeHref) =>
        scopeHref ? (
          <ChipGroup {...props} className={group({ className })}>
            {scopeChip}
            <ChipGroup
              {...props}
              href={href}
              aria-label={ariaLabel}
              className={group({ className: target() })}
            >
              {children}
            </ChipGroup>
          </ChipGroup>
        ) : (
          <ChipGroup
            {...props}
            href={href}
            aria-label={ariaLabel}
            className={group({ className })}
          >
            {scopeChip}
            {children}
          </ChipGroup>
        )
      }
    </ScopeLink>
  );
}
