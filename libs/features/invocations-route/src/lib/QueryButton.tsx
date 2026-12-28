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
    compact: 'hidden',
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
        compact: 'max-sm:inline md:@max-[58rem]/detail-tabs:inline',
        field: 'max-sm:sr-only md:@max-[58rem]/detail-tabs:sr-only',
        value:
          'font-medium whitespace-nowrap max-sm:sr-only md:@max-[58rem]/detail-tabs:sr-only',
        chevron: 'opacity-80 max-sm:hidden md:@max-[58rem]/detail-tabs:hidden',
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
      <span aria-hidden className={s.compact()}>
        Sort
      </span>
      {field != null && <span className={s.field()}>{field}</span>}
      {value != null && <span className={s.value()}>{value}</span>}
      <Icon name={IconName.ChevronsUpDown} className={s.chevron()} />
    </Button>
  );
}

export type SortMenuOrder = 'ASC' | 'DESC';

export interface SortMenuItem<Field extends string> {
  id: Field;
  label: string;
  isDisabled?: boolean;
  note?: ReactNode;
  order?: SortMenuOrder;
}

export function SortMenu<Field extends string>({
  field,
  order,
  items,
  noneId,
  variant,
  onFieldChange,
  onOrderChange,
}: {
  field: Field;
  order: SortMenuOrder;
  items: SortMenuItem<Field>[];
  noneId?: Field;
  variant?: QueryButtonVariant;
  onFieldChange: (field: Field) => void;
  onOrderChange: (order: SortMenuOrder) => void;
}) {
  const isNone = noneId !== undefined && field === noneId;
  const fixedOrder = items.find((item) => item.id === field)?.order;
  const shownOrder = fixedOrder ?? order;
  return (
    <Dropdown>
      <DropdownTrigger>
        <QueryButton
          variant={variant}
          field={isNone ? 'No sorting' : 'Sort by'}
          value={
            isNone ? undefined : items.find((item) => item.id === field)?.label
          }
          operation={
            isNone ? (
              <Icon name={IconName.Minus} size="sm" />
            ) : (
              <Icon
                name={
                  shownOrder === 'ASC' ? IconName.ArrowUp : IconName.ArrowDown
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
            selectedItems={[field]}
            disabledItems={items
              .filter((item) => item.isDisabled)
              .map((item) => item.id)}
            onSelect={(value) => onFieldChange(value as Field)}
          >
            {items.map((item) => (
              <DropdownItem key={item.id} value={item.id}>
                {item.label}
                {item.note && (
                  <span className="ml-2 text-xs text-subtle">{item.note}</span>
                )}
              </DropdownItem>
            ))}
          </DropdownMenu>
        </DropdownSection>
        {!isNone && !fixedOrder && (
          <DropdownSection>
            <DropdownMenu
              selectable
              selectedItems={[order]}
              onSelect={(value) => onOrderChange(value as SortMenuOrder)}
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
  const transitionSort = useInvocationTransitionSort();
  const canSortByTransition = transitionSort !== undefined;
  const isTransitionSortUnavailable = !transitionSortSupportsFilters(
    transitionSort,
    filterFields,
  );
  const items: SortMenuItem<SortSelection['field']>[] = [
    { id: SORT_NONE, label: 'No sorting' },
    ...SORT_COLUMN_KEYS.filter((field) =>
      isSortFieldAvailable(field, canSortByTransition),
    ).map((field) => {
      const isDisabled =
        field === 'transitioned_at' && isTransitionSortUnavailable;
      return {
        id: field,
        label: SORT_FIELD_LABELS[field],
        isDisabled,
        note: isDisabled
          ? transitionSort === 'entry-tables'
            ? 'Not available with these filters'
            : 'Needs a status filter'
          : undefined,
      };
    }),
  ];
  return (
    <SortMenu
      variant={variant}
      field={sortParams.field}
      order={sortParams.order}
      items={items}
      noneId={SORT_NONE}
      onFieldChange={(field) =>
        setSortParams((sortParams) => ({ ...sortParams, field }))
      }
      onOrderChange={(order) =>
        setSortParams((sortParams) => ({ ...sortParams, order }))
      }
    />
  );
}
