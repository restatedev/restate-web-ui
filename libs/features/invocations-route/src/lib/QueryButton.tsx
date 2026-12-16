import { Button } from '@restate/ui-button';
import {
  Dropdown,
  DropdownItem,
  DropdownMenu,
  DropdownPopover,
  DropdownSection,
  DropdownTrigger,
} from '@restate/ui-dropdown';
import { Icon, IconName } from '@restate/ui-icons';
import { tv } from '@restate/util-styles';
import { Dispatch, ReactNode, SetStateAction } from 'react';
import { transitionSortSupportsFilters } from '@restate/data-access-query';
import { useInvocationTransitionSort } from '@restate/data-access-admin-api-hooks';
import {
  isSortFieldAvailable,
  SORT_COLUMN_KEYS,
  SORT_NONE,
  type SortSelection,
} from './useInvocationsQueryFilters';

const SORT_FIELD_LABELS: Record<
  Exclude<SortSelection['field'], typeof SORT_NONE>,
  string
> = {
  created_at: 'Created at',
  transitioned_at: 'Last status change',
};

type QueryButtonVariant = 'filterBar' | 'toolbar';

const queryButtonStyles = tv({
  slots: {
    button: '',
    operation: 'font-mono',
    field: 'shrink-0 whitespace-nowrap',
    value: 'font-semibold',
    chevron: 'h-3.5 w-3.5 shrink-0',
  },
  variants: {
    variant: {
      filterBar: {
        button:
          'flex min-w-0 shrink-0 items-center gap-[0.7ch] rounded-lg bg-inverse-tint px-1.5 py-1 text-xs text-inverse hover:bg-inverse-tint-strong pressed:bg-inverse-tint-strong',
        value: 'truncate',
        chevron: 'ml-2',
      },
      toolbar: {
        button: 'max-md:-ml-2',
        field: 'max-sm:sr-only',
        value: 'font-medium whitespace-nowrap max-sm:sr-only',
        chevron: 'opacity-80 max-sm:hidden',
      },
    },
  },
  defaultVariants: {
    variant: 'filterBar',
  },
});

function QueryButton({
  operation,
  field,
  value,
  variant,
}: {
  operation: ReactNode;
  field: ReactNode;
  value?: ReactNode;
  variant?: QueryButtonVariant;
}) {
  const s = queryButtonStyles({ variant });
  return (
    <Button
      variant={variant === 'toolbar' ? 'ghost' : 'secondary'}
      size={variant === 'toolbar' ? 'lg' : undefined}
      className={s.button()}
    >
      {operation != null && <span className={s.operation()}>{operation}</span>}
      {variant === 'toolbar' && (
        <span aria-hidden className="sm:hidden">
          Sort
        </span>
      )}
      {field != null && <span className={s.field()}>{field}</span>}
      {value != null && <span className={s.value()}>{value}</span>}
      <Icon name={IconName.ChevronsUpDown} className={s.chevron()} />
    </Button>
  );
}

export function Sort({
  setSortParams,
  sortParams,
  variant,
  filterFields = [],
}: {
  sortParams: SortSelection;
  setSortParams: Dispatch<SetStateAction<SortSelection>>;
  variant?: QueryButtonVariant;
  filterFields?: Iterable<string>;
}) {
  const isNone = sortParams.field === SORT_NONE;
  const transitionSort = useInvocationTransitionSort();
  const canSortByTransition = transitionSort !== undefined;
  const isTransitionSortUnavailable = !transitionSortSupportsFilters(
    transitionSort,
    filterFields,
  );
  return (
    <Dropdown>
      <DropdownTrigger>
        <QueryButton
          variant={variant}
          field={isNone ? 'No sorting' : 'Sort by'}
          value={
            sortParams.field === SORT_NONE
              ? undefined
              : SORT_FIELD_LABELS[sortParams.field]
          }
          operation={
            isNone ? (
              <Icon name={IconName.Minus} size="sm" />
            ) : (
              <Icon
                name={
                  sortParams.order === 'ASC'
                    ? IconName.ArrowUp
                    : IconName.ArrowDown
                }
                size="sm"
              />
            )
          }
        />
      </DropdownTrigger>
      <DropdownPopover>
        <DropdownSection title="Sort by">
          <DropdownMenu
            selectable
            selectedItems={[sortParams?.field]}
            disabledItems={
              isTransitionSortUnavailable ? ['transitioned_at'] : []
            }
            onSelect={(value) =>
              setSortParams((sortParams) => ({
                ...sortParams,
                field: value as SortSelection['field'],
              }))
            }
          >
            <DropdownItem key={SORT_NONE} value={SORT_NONE}>
              No sorting
            </DropdownItem>
            {SORT_COLUMN_KEYS.filter((field) =>
              isSortFieldAvailable(field, canSortByTransition),
            ).map((item) => (
              <DropdownItem key={item} value={item}>
                {SORT_FIELD_LABELS[item]}
                {item === 'transitioned_at' && isTransitionSortUnavailable && (
                  <span className="ml-2 text-xs text-subtle">
                    {transitionSort === 'entry-tables'
                      ? 'Not available with these filters'
                      : 'Needs a status filter'}
                  </span>
                )}
              </DropdownItem>
            ))}
          </DropdownMenu>
        </DropdownSection>
        {!isNone && (
          <DropdownSection>
            <DropdownMenu
              selectable
              selectedItems={[sortParams?.order]}
              onSelect={(value) =>
                setSortParams((sortParams) => ({
                  ...sortParams,
                  order: value as SortSelection['order'],
                }))
              }
            >
              <DropdownItem value="ASC">Ascending</DropdownItem>
              <DropdownItem value="DESC">Descending</DropdownItem>
            </DropdownMenu>
          </DropdownSection>
        )}
      </DropdownPopover>
    </Dropdown>
  );
}
