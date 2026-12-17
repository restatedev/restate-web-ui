import type { ComponentProps } from 'react';
import { Icon, IconName } from '@restate/ui-icons';
import { FocusShortcutKey } from '@restate/ui-keyboard';
import {
  AddQueryTrigger,
  QueryBuilder,
  useQueryBuilder,
  useQuerySchema,
} from '@restate/ui-query-builder';
import { tv } from '@restate/util-styles';
import { ClearFiltersButton } from './ClearFiltersButton';
import { ToolbarFilterChip } from './FilterChip';

export {
  QueryClause,
  type QueryClauseDateRangeValue,
  type QueryClauseOperation,
  type QueryClauseOperationId,
  type QueryClauseOption,
  type QueryClauseSchema,
  type QueryClauseType,
  type QueryClauseValue,
  queryClauseOperationRequiresValue,
} from '@restate/ui-query-builder';

export const FilterBuilder = QueryBuilder;
export const useFilterBuilder = useQueryBuilder;

export type AddFilterTriggerVariant = 'default' | 'toolbar';

export type AddFilterTriggerProps = Omit<
  ComponentProps<typeof AddQueryTrigger>,
  'clearAction'
> & {
  variant?: AddFilterTriggerVariant;
  onClear?: () => void;
  clearLabel?: string;
  align?: 'start' | 'end';
};

const toolbarStyles = tv({
  slots: {
    root: '@container/filters h-(--toolbar-control-height) w-full max-w-[52ch] min-w-0 rounded-lg border border-default bg-surface pr-1 pl-1.5 text-primary shadow-xs hover:border-strong has-[input[data-focused=true]]:border-accent-strong has-[input[data-focused=true]]:ring-1 has-[input[data-focused=true]]:ring-focus',
    input:
      '@container/search min-w-28 @max-[20rem]/filters:min-w-20 @max-[14rem]/filters:min-w-12 [&_input]:min-h-8 [&_input]:py-1 [&_input]:text-ellipsis [&_input]:placeholder:text-muted [&_input]:@max-[5.5rem]/search:placeholder:text-transparent',
    tagGroup: 'w-fit max-w-none shrink-0 gap-1.5',
    popover: 'w-80 max-w-[calc(100vw-2rem)] min-w-0',
    option: '',
  },
  variants: {
    align: { start: {}, end: { root: 'ml-auto' } },
    isDisabled: {
      true: {
        root: 'bg-transparent shadow-none hover:border-default',
        input: '[&_input]:placeholder:text-subtle',
      },
    },
    isGrouped: {
      true: {},
      false: {
        popover: 'bg-surface/95 p-1',
        option: 'px-2.5 py-1',
      },
    },
  },
});

export function AddFilterTrigger({
  variant = 'default',
  onClear,
  clearLabel,
  align = 'end',
  ...props
}: AddFilterTriggerProps) {
  const isGrouped = useQuerySchema().some((field) => field.group);
  if (variant === 'default') {
    return <AddQueryTrigger {...props} />;
  }
  const { root, input, tagGroup, popover, option } = toolbarStyles({
    isGrouped,
    align,
    isDisabled: props.disabled,
  });
  return (
    <AddQueryTrigger
      inputPrefix={
        <Icon
          name={IconName.Search}
          size="md"
          tone={props.disabled ? 'subtle' : 'muted'}
        />
      }
      tagsPlacement="after"
      clearAction={
        onClear ? (
          <ClearFiltersButton
            onClear={onClear}
            label={
              clearLabel ??
              (props.isItemHidden ? 'Clear filters in this field' : undefined)
            }
          />
        ) : undefined
      }
      maxVisibleChips="auto"
      compactPlaceholder={props.disabled ? undefined : 'Filter…'}
      chipOverflowStrategy="fit"
      showSectionTitle={false}
      popoverPlacement="bottom start"
      {...props}
      className={root({ className: props.className })}
      inputClassName={input({ className: props.inputClassName })}
      tagGroupClassName={tagGroup({ className: props.tagGroupClassName })}
      popoverClassName={popover({ className: props.popoverClassName })}
      optionClassName={option({ className: props.optionClassName })}
    >
      {props.children ?? ((chip) => <ToolbarFilterChip {...chip} />)}
    </AddQueryTrigger>
  );
}

export function FilterShortcutTrigger() {
  return <FocusShortcutKey className="mr-1 ml-1" />;
}
