import { Button } from '@restate/ui-button';
import { Chip, ChipGroup, ChipSegment } from '@restate/ui-chip';
import {
  Dropdown,
  DropdownItem,
  DropdownMenu,
  DropdownPopover,
  DropdownSection,
  DropdownTrigger,
} from '@restate/ui-dropdown';
import { FormFieldInput, FormFieldNumberInput } from '@restate/ui-form-field';
import { Icon, IconName } from '@restate/ui-icons';
import {
  QueryClause,
  QueryClauseOperationId,
  QueryClauseOption,
  QueryClauseType,
  queryClauseOperationRequiresValue,
  useFinishNewQuery,
  useNewQueryId,
} from '@restate/ui-query-builder';
import { tv } from '@restate/util-styles';
import {
  PropsWithChildren,
  ReactNode,
  RefObject,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useFocusRing } from 'react-aria';
import { Form, useLocation, useNavigationType } from 'react-router';
import { DateFilterEditor } from './DateFilterEditor';
import { FilterOperationPicker } from './FilterOperationPicker';

const darkChipStyles = tv({
  base: 'contents',
});

const darkChipButtonStyles = tv({
  base: 'flex min-w-0 items-center gap-[0.7ch] rounded-lg bg-inverse-tint px-1.5 py-1 text-xs text-inverse hover:bg-inverse-tint-strong pressed:bg-inverse-tint-strong',
});

const darkChipValueStyles = tv({
  base: 'max-w-56 min-w-0 truncate font-semibold',
});

const lightGroupStyles = tv({
  base: 'min-w-0 text-xs has-[[data-chip-overlay]_button:disabled]:opacity-60 [&>[data-chip]:not(:first-child)]:-ml-1.5',
});

const lightChipStyles = tv({
  base: '[&>[data-chip-segment]:not(:last-child)]:shrink-0',
});

const removeChipStyles = tv({
  base: 'shrink-0',
});

const lightValueStyles = tv({
  base: 'flex min-w-0 items-center gap-1 truncate',
  variants: {
    isRichValue: {
      true: [
        '[&_[data-chip-group]>*:not(:first-child)]:-ml-1!',
        '[&_[data-chip]]:[--chip-height:1.25rem]',
        '[&_[data-chip]]:[--chip-radius:0.375rem]',
        '[&_[data-chip]_[data-chip-segment]:first-child_[data-chip-segment-inner]]:pl-0.5',
        '[&_[data-chip]_[data-chip-segment]:first-child_[data-chip-segment-inner]:has(svg)]:pl-1.5',
      ],
      false: 'max-w-28 text-primary',
    },
    appearance: {
      light: '',
      segments: '',
    },
  },
  compoundVariants: [
    { isRichValue: false, appearance: 'light', class: 'font-mono' },
    {
      isRichValue: false,
      appearance: 'segments',
      class: 'block max-w-56 font-medium',
    },
  ],
  defaultVariants: { isRichValue: false, appearance: 'light' },
});

const lightOperationStyles = tv({
  base: 'gap-0.5 bg-subtle',
  variants: {
    appearance: {
      light: 'px-1.5 font-mono text-subtle',
      segments: 'text-muted',
    },
  },
  defaultVariants: { appearance: 'light' },
});

const chipPopoverStyles = tv({
  base: 'max-w-[calc(100vw-2rem)] min-w-[min(20rem,calc(100vw-2rem))]!',
  variants: { hasManyOperations: { true: 'w-80' } },
});

const operationFieldStyles = tv({
  base: 'min-w-0 pl-1 text-xs font-semibold wrap-anywhere text-secondary',
});

const operationHeaderStyles = tv({
  base: 'flex min-h-10.5 flex-wrap items-center justify-between gap-x-3 gap-y-1.5 px-1.5 pt-1.5 pb-2',
  variants: {
    multiple: { true: 'flex-nowrap [&>div]:shrink-0' },
  },
});

const selectAllStyles = tv({
  base: 'text-xs',
  variants: {
    isInHeader: {
      true: 'min-w-22 shrink-0 px-2',
      false: 'mr-2 ml-auto',
    },
  },
});

const compactChipStyles = tv({
  slots: {
    root: 'flex min-w-0 items-center text-xs',
    trigger:
      'flex min-w-0 items-center border-0 shadow-none outline-offset-2 hover:bg-transparent pressed:bg-transparent',
    key: 'shrink-0 whitespace-nowrap',
    operation: 'shrink-0 whitespace-nowrap',
    value: 'max-w-48 min-w-0 truncate',
    remove:
      'h-5 w-5 shrink-0 rounded-md p-0 text-subtle shadow-none hover:bg-danger-subtle hover:text-danger pressed:bg-danger-muted',
  },
  variants: {
    appearance: {
      soft: {
        root: 'h-6.5 rounded-lg border border-tint bg-surface pr-0.5 shadow-xs',
        trigger: 'h-full gap-1 rounded-lg bg-transparent py-0 pr-1 pl-2',
        key: 'text-muted',
        operation: 'text-subtle',
        value: 'font-medium text-primary',
      },
    },
  },
});

function readableValue(value: ReactNode) {
  return typeof value === 'string'
    ? value.replace(/https?:\/\//g, '').replace(/\/(?=,|\s|$)/g, '')
    : value;
}

export interface FilterChipProps {
  item: QueryClause<QueryClauseType>;
  onRemove?: VoidFunction;
  onUpdate?: (item: QueryClause<QueryClauseType>) => void;
  formRef?: RefObject<HTMLFormElement | null>;
  emptyValueLabel?: string;
  appearance?: 'dark' | 'light' | 'segments' | 'soft';
  showRemove?: boolean;
  popoverPlacement?: 'top' | 'bottom';
  operationPicker?: 'menu' | 'tabs';
  disabled?: boolean;
  className?: string;
  buttonClassName?: string;
  valueClassName?: string;
  popoverClassName?: string;
  renderValue?: (item: QueryClause<QueryClauseType>) => ReactNode;
  renderOption?: (
    option: QueryClauseOption,
    item: QueryClause<QueryClauseType>,
  ) => ReactNode;
}

export function ToolbarFilterChip(
  props: Omit<
    FilterChipProps,
    'appearance' | 'operationPicker' | 'popoverPlacement'
  >,
) {
  return (
    <FilterChip
      emptyValueLabel="…"
      showRemove
      {...props}
      appearance="segments"
      popoverPlacement="bottom"
      operationPicker="tabs"
    />
  );
}

export function FilterChip({
  item,
  onRemove,
  onUpdate,
  formRef,
  emptyValueLabel,
  appearance = 'dark',
  showRemove = false,
  popoverPlacement = 'top',
  operationPicker = 'menu',
  disabled = false,
  className,
  buttonClassName,
  valueClassName,
  popoverClassName,
  renderValue,
  renderOption,
}: FilterChipProps) {
  const isNew = useNewQueryId() === item.id;
  const finishNew = useFinishNewQuery();
  const close = () => {
    finishNew();
    setTimeout(() => formRef?.current?.requestSubmit(), 0);
  };

  const valueContent = renderValue
    ? renderValue(item)
    : item.type === 'STRING_LIST' &&
        (!item.value.operation || item.value.operation === 'IN') &&
        (item.isAllSelected || item.isNothingSelected)
      ? 'Any'
      : item.valueLabel ||
        (queryClauseOperationRequiresValue(item.value.operation)
          ? (emptyValueLabel ?? '?')
          : '');
  const hasValue = Boolean(valueContent);

  if (appearance === 'soft') {
    const s = compactChipStyles({ appearance });
    const value = hasValue ? readableValue(valueContent) : undefined;
    return (
      <div className={s.root({ className })}>
        <EditFilterTrigger
          clause={item}
          onRemove={onRemove}
          onUpdate={onUpdate}
          onClose={close}
          isNew={isNew}
          popoverPlacement={popoverPlacement}
          operationPicker={operationPicker}
          popoverClassName={popoverClassName}
          renderOption={renderOption}
        >
          <Button
            autoFocus={isNew}
            data-filter-id={item.id}
            variant="secondary"
            disabled={disabled}
            aria-label={`Edit ${item.label} filter`}
            className={s.trigger({ className: buttonClassName })}
          >
            <span className={s.key()}>{item.label}</span>
            {item.operationLabel && (
              <span className={s.operation()}>{item.operationLabel}</span>
            )}
            {(value ||
              queryClauseOperationRequiresValue(item.value.operation)) && (
              <span className={s.value({ className: valueClassName })}>
                {value ?? emptyValueLabel ?? '?'}
              </span>
            )}
          </Button>
        </EditFilterTrigger>
        {showRemove && onRemove && (
          <Button
            type="button"
            variant="icon"
            aria-label={`Remove ${item.label} filter`}
            className={s.remove()}
            onClick={onRemove}
          >
            <Icon name={IconName.X} size="xs" />
          </Button>
        )}
      </div>
    );
  }

  if (appearance === 'light' || appearance === 'segments') {
    const hasRemove = Boolean(!isNew && showRemove && onRemove);
    return (
      <ChipGroup className={lightGroupStyles({ className })}>
        <EditFilterTrigger
          clause={item}
          onRemove={onRemove}
          onUpdate={onUpdate}
          onClose={close}
          isNew={isNew}
          popoverPlacement={popoverPlacement}
          operationPicker={operationPicker}
          popoverClassName={popoverClassName}
          renderOption={renderOption}
        >
          <Chip
            left="straight"
            right={hasRemove ? 'angled' : 'straight'}
            size="lg"
            className={lightChipStyles()}
            overlay={
              <Button
                autoFocus={isNew}
                data-filter-id={item.id}
                variant="icon"
                disabled={disabled}
                aria-label={`Edit ${item.label} filter`}
                className={
                  'rounded-lg border-0 bg-transparent p-0 shadow-none outline-offset-0 hover:bg-transparent pressed:bg-transparent ' +
                  (buttonClassName ?? '')
                }
              />
            }
          >
            <ChipSegment className="gap-1 bg-accent-subtle px-2">
              {appearance === 'light' && (
                <Icon
                  name={IconName.ListFilter}
                  size="xs"
                  className="text-accent"
                />
              )}
              <span className="truncate font-medium text-accent-strong">
                {item.label}
              </span>
            </ChipSegment>
            {!isNew && item.operationLabel && (
              <ChipSegment className={lightOperationStyles({ appearance })}>
                {item.operationLabel}
                {!hasValue && (
                  <Icon
                    name={IconName.ChevronsUpDown}
                    size="xs"
                    tone="subtle"
                  />
                )}
              </ChipSegment>
            )}
            {!isNew && (hasValue || !item.operationLabel) && (
              <ChipSegment className="gap-0.5 px-2.5">
                <span
                  className={lightValueStyles({
                    isRichValue: Boolean(renderValue),
                    appearance,
                    className: valueClassName,
                  })}
                >
                  {valueContent}
                </span>
                <Icon name={IconName.ChevronsUpDown} size="xs" tone="subtle" />
              </ChipSegment>
            )}
          </Chip>
        </EditFilterTrigger>
        {hasRemove && onRemove && (
          <Chip
            left="angled"
            right="straight"
            size="lg"
            containerClassName={removeChipStyles()}
          >
            <ChipSegment className="p-0">
              <Button
                type="button"
                variant="icon"
                aria-label={`Remove ${item.label} filter`}
                className="h-full w-full rounded-[inherit] rounded-l-none py-0 pr-1 pl-2 text-subtle shadow-none hover:bg-danger-subtle hover:text-danger pressed:bg-danger-muted"
                onClick={onRemove}
              >
                <Icon name={IconName.X} size="xs" />
              </Button>
            </ChipSegment>
          </Chip>
        )}
      </ChipGroup>
    );
  }

  return (
    <div className={darkChipStyles({ className })}>
      <EditFilterTrigger
        clause={item}
        onRemove={onRemove}
        onUpdate={onUpdate}
        onClose={close}
        isNew={isNew}
        popoverPlacement={popoverPlacement}
        operationPicker={operationPicker}
        popoverClassName={popoverClassName}
        renderOption={renderOption}
      >
        <Button
          autoFocus={isNew}
          data-filter-id={item.id}
          variant="secondary"
          disabled={disabled}
          className={darkChipButtonStyles({ className: buttonClassName })}
        >
          <Icon
            name={IconName.ListFilter}
            size="sm"
            className="text-current opacity-70"
          />
          <span className="shrink-0 whitespace-nowrap">{item.label}</span>
          {item.operationLabel?.split(' ').map((segment) => (
            <span className="shrink-0 font-mono" key={segment}>
              {segment}
            </span>
          ))}
          {hasValue && (
            <span
              className={darkChipValueStyles({ className: valueClassName })}
            >
              {valueContent}
            </span>
          )}
          <Icon name={IconName.ChevronsUpDown} size="sm" className="ml-1" />
        </Button>
      </EditFilterTrigger>
      {showRemove && onRemove && (
        <Button
          type="button"
          variant="icon"
          aria-label={`Remove ${item.label} filter`}
          className="min-h-[1.625rem] self-stretch rounded-l-none rounded-r-lg px-1 py-0 text-inverse-muted hover:bg-inverse-tint hover:text-inverse pressed:bg-inverse-tint-strong"
          onClick={onRemove}
        >
          <Icon name={IconName.X} size="sm" />
        </Button>
      )}
    </div>
  );
}

function EditFilterTrigger({
  children,
  onRemove,
  onUpdate: commit,
  clause: applied,
  isNew,
  onClose,
  popoverPlacement,
  operationPicker,
  popoverClassName,
  renderOption,
}: PropsWithChildren<{
  clause: QueryClause<QueryClauseType>;
  onRemove?: VoidFunction;
  onUpdate?: (item: QueryClause<QueryClauseType>) => void;
  isNew?: boolean;
  onClose?: VoidFunction;
  popoverPlacement: 'top' | 'bottom';
  operationPicker: 'menu' | 'tabs';
  popoverClassName?: string;
  renderOption?: (
    option: QueryClauseOption,
    item: QueryClause<QueryClauseType>,
  ) => ReactNode;
}>) {
  const canChangeOperation = applied.operations.length > 1;
  const operationTabs = operationPicker === 'tabs';
  const showHeader = operationTabs || !canChangeOperation;
  const [draft, setDraft] = useState<QueryClause<QueryClauseType>>();
  const draftRef = useRef(draft);
  const { key: locationKey } = useLocation();
  const navigationType = useNavigationType();
  const appliedKey = JSON.stringify([applied.id, applied.value]);
  const previousAppliedKey = useRef(appliedKey);
  useLayoutEffect(() => {
    const changed = previousAppliedKey.current !== appliedKey;
    previousAppliedKey.current = appliedKey;
    if (!draftRef.current || (!changed && navigationType !== 'POP')) return;
    draftRef.current = undefined;
    setDraft(undefined);
  }, [appliedKey, locationKey, navigationType]);

  const updateDraft = (next: typeof draft) => {
    draftRef.current = next;
    setDraft(next);
  };
  const field = applied.schema;
  const withCurrentOptions = (selection: QueryClause<QueryClauseType>) =>
    field.options && !field.loadOptions && field.options !== selection.options
      ? new QueryClause(field, selection.value)
      : selection;
  const clause = withCurrentOptions(draft ?? applied);
  const usesDraft =
    operationTabs && applied.type !== 'DATE' && !applied.schema.loadOptions;
  const onUpdate = usesDraft ? updateDraft : commit;
  const selectedOperations = useMemo(
    () => (clause.value.operation ? [clause.value.operation] : []),
    [clause.value.operation],
  );
  const [isOpen, setIsOpen] = useState(false);
  const { focusProps, isFocusVisible: operatorHasKeyboardFocus } = useFocusRing(
    { within: true },
  );

  useEffect(() => {
    if (isNew) {
      setIsOpen(true);
    }
  }, [isNew]);

  const finish = (action: 'apply' | 'remove' = 'apply') => {
    updateDraft(undefined);
    setIsOpen(false);
    if (action === 'remove' && onRemove) {
      onRemove();
    } else {
      onClose?.();
    }
  };

  const close = () => {
    if (usesDraft && !isNew && !draftRef.current) {
      setIsOpen(false);
      return;
    }
    const selection = withCurrentOptions(draftRef.current ?? applied);
    if (!selection.isValid) {
      finish('remove');
      return;
    }
    if (draftRef.current) {
      commit?.(selection);
    }
    finish();
  };

  const changeOperation = (operation: QueryClauseOperationId) => {
    const requiresValue = queryClauseOperationRequiresValue(operation);
    const newClause = new QueryClause(clause.schema, {
      operation,
      ...(requiresValue && {
        value: clause.value.value,
      }),
      fieldValue: clause.value.fieldValue,
    });
    if (newClause.schema.loadOptions) {
      newClause.schema.loadOptions().then(() => onUpdate?.(newClause));
    } else {
      onUpdate?.(newClause);
    }
  };
  const selectAll = clause.type === 'STRING_LIST' &&
    Number(clause.options?.length) > 1 && (
      <Button
        variant="icon"
        className={selectAllStyles({ isInHeader: showHeader })}
        onClick={() => {
          const value = clause.isAllSelected
            ? []
            : clause.options?.map(({ value }) => value) || [];
          onUpdate?.(
            new QueryClause(
              { ...clause.schema, options: clause.options },
              { ...clause.value, value },
            ),
          );
        }}
      >
        {clause.isAllSelected ? 'Deselect all' : 'Select all'}
      </Button>
    );

  return (
    <Dropdown
      isOpen={isOpen}
      onOpenChange={(open) => {
        if (!open && isOpen) {
          close();
        } else {
          setIsOpen(open);
        }
      }}
    >
      <DropdownTrigger>{children}</DropdownTrigger>
      <DropdownPopover
        placement={popoverPlacement}
        className={chipPopoverStyles({
          hasManyOperations: operationTabs && clause.operations.length > 3,
          className: popoverClassName,
        })}
      >
        <Form
          onSubmit={(event) => {
            event.preventDefault();
            event.stopPropagation();
            close();
          }}
          onKeyDown={(event) => {
            if (
              event.key === 'Escape' &&
              usesDraft &&
              !event.defaultPrevented &&
              !event.nativeEvent.isComposing
            ) {
              event.preventDefault();
              event.stopPropagation();
              updateDraft(undefined);
              setIsOpen(false);
              if (isNew) onRemove?.();
              return;
            }
            if (event.key === 'Backspace') {
              event.stopPropagation();
            }
          }}
        >
          {clause.type === 'DATE' ? (
            <DateFilterEditor
              clause={clause}
              onUpdate={onUpdate}
              onApply={finish}
            />
          ) : (
            <>
              {showHeader ? (
                <div
                  {...focusProps}
                  className={operationHeaderStyles({
                    multiple: clause.type === 'STRING_LIST',
                  })}
                >
                  <h3 className={operationFieldStyles()}>
                    {canChangeOperation ? clause.schema.label : clause.label}
                    {!canChangeOperation && clause.operationLabel && (
                      <>
                        {' '}
                        <span className="font-mono">
                          {clause.operationLabel}
                        </span>
                      </>
                    )}
                  </h3>
                  {canChangeOperation && (
                    <FilterOperationPicker
                      applied={applied}
                      value={clause.value.operation ?? null}
                      onChange={changeOperation}
                    />
                  )}
                  {selectAll}
                </div>
              ) : (
                <DropdownSection title={clause.label}>
                  <DropdownMenu
                    selectable
                    multiple
                    selectedItems={selectedOperations}
                    autoFocus={false}
                    onSelect={(operations) => {
                      if (operations instanceof Set && operations.size > 0) {
                        changeOperation(
                          Array.from(operations).at(
                            -1,
                          ) as QueryClauseOperationId,
                        );
                      }
                    }}
                  >
                    {clause.operations.map((operation) => (
                      <DropdownItem
                        value={operation.value}
                        key={operation.value}
                      >
                        {operation.label}
                        {operation.description}
                      </DropdownItem>
                    ))}
                  </DropdownMenu>
                </DropdownSection>
              )}
              {!showHeader && selectAll}
              <DropdownSection>
                <ValueSelector
                  autoFocus={!operatorHasKeyboardFocus}
                  clause={clause}
                  onUpdate={onUpdate}
                  renderOption={renderOption}
                />
              </DropdownSection>
            </>
          )}
          <div className="mt-1 flex items-center justify-between gap-2 px-2 pb-2">
            {onRemove ? (
              <Button
                variant="destructive"
                className="border-transparent bg-transparent bg-none px-4 py-1 text-danger-strong shadow-none drop-shadow-none hover:bg-linear-to-b hover:text-inverse hover:drop-shadow-xs pressed:bg-linear-to-b pressed:text-inverse pressed:drop-shadow-xs"
                onClick={() => finish('remove')}
              >
                Remove
              </Button>
            ) : (
              <span />
            )}
            <Button type="submit" variant="primary" className="px-4 py-1">
              Done
            </Button>
          </div>
        </Form>
      </DropdownPopover>
    </Dropdown>
  );
}

function ValueSelector({
  autoFocus,
  clause,
  onUpdate,
  renderOption,
}: {
  autoFocus: boolean;
  clause: QueryClause<QueryClauseType>;
  onUpdate?: (item: QueryClause<QueryClauseType>) => void;
  renderOption?: (
    option: QueryClauseOption,
    item: QueryClause<QueryClauseType>,
  ) => ReactNode;
}) {
  if (
    clause.options?.length === 0 &&
    queryClauseOperationRequiresValue(clause.value.operation)
  ) {
    return (
      <p role="status" className="px-3 py-2 text-0.5xs text-muted">
        No options available
      </p>
    );
  }
  if (clause.type === 'STRING_LIST' && clause.options) {
    const options = clause.options;
    const missing = new Set(
      Array.isArray(clause.value.value) ? clause.value.value : [],
    );
    for (const { value } of options) missing.delete(value);
    const visibleOptions: QueryClauseOption[] = missing.size
      ? [
          ...Array.from(missing, (value) => ({ value, label: value })),
          ...options,
        ]
      : options;
    return (
      <DropdownMenu
        autoFocus
        selectable
        multiple
        selectedItems={clause.value.value as string[]}
        onSelect={(values) => {
          const value =
            values === 'all'
              ? options.map((option) => option.value)
              : Array.from(values, String);
          onUpdate?.(
            new QueryClause(
              { ...clause.schema, options },
              { ...clause.value, value },
            ),
          );
        }}
        className="max-h-96"
      >
        {visibleOptions.map((option) => (
          <DropdownItem value={option.value} key={option.value}>
            {renderOption ? (
              renderOption(option, clause)
            ) : (
              <div className="flex flex-col gap-0.5">
                {option.label}
                <div className="text-xs opacity-80">{option.description}</div>
              </div>
            )}
          </DropdownItem>
        ))}
      </DropdownMenu>
    );
  }

  if (clause.type === 'STRING' || clause.type === 'CUSTOM_STRING') {
    if (!queryClauseOperationRequiresValue(clause.value.operation)) {
      return null;
    }
    if (clause.options) {
      return (
        <DropdownMenu
          autoFocus
          selectable
          shouldCloseOnSelect={false}
          selectedItems={
            typeof clause.value.value === 'string' ? [clause.value.value] : []
          }
          onSelect={(value) => {
            onUpdate?.(
              new QueryClause(clause.schema, { ...clause.value, value }),
            );
          }}
        >
          {clause.options.map((option) => (
            <DropdownItem value={option.value} key={option.value}>
              {renderOption ? (
                renderOption(option, clause)
              ) : (
                <div className="flex flex-col gap-0.5">
                  {option.label}
                  <div className="text-xs opacity-80">{option.description}</div>
                </div>
              )}
            </DropdownItem>
          ))}
        </DropdownMenu>
      );
    }
    return (
      <FormFieldInput
        autoFocus={autoFocus}
        label={clause.label}
        placeholder={clause.label}
        value={String(clause.value.value ?? '')}
        onChange={(value) => {
          onUpdate?.(
            new QueryClause(clause.schema, { ...clause.value, value }),
          );
        }}
        className="m-1 [&_label]:hidden"
      />
    );
  }

  if (clause.type === 'KEY_VALUE') {
    return (
      <>
        <FormFieldInput
          autoFocus={!clause.value.fieldValue}
          label="Key"
          placeholder="Key"
          value={clause.value.fieldValue ?? ''}
          onChange={(fieldValue) => {
            onUpdate?.(
              new QueryClause(clause.schema, {
                ...clause.value,
                fieldValue,
              }),
            );
          }}
          className="m-1 [&_label]:hidden"
        />
        {queryClauseOperationRequiresValue(clause.value.operation) && (
          <FormFieldInput
            autoFocus={Boolean(clause.value.fieldValue)}
            label="Value"
            placeholder="Value"
            value={clause.value.value as string}
            onChange={(value) => {
              onUpdate?.(
                new QueryClause(clause.schema, { ...clause.value, value }),
              );
            }}
            className="m-1 [&_label]:hidden"
          />
        )}
      </>
    );
  }

  if (clause.type === 'NUMBER') {
    return (
      <FormFieldNumberInput
        autoFocus
        label={clause.label}
        placeholder={clause.label}
        value={
          typeof clause.value.value === 'number'
            ? clause.value.value
            : Number.NaN
        }
        onChange={(value) => {
          onUpdate?.(
            new QueryClause(clause.schema, {
              ...clause.value,
              value: Number.isFinite(value) ? value : undefined,
            }),
          );
        }}
        className="m-1 [&_label]:hidden"
      />
    );
  }

  return null;
}

const summaryStyles = tv({
  slots: {
    field: 'gap-1 bg-accent-subtle px-1.5',
    fieldIcon: 'text-accent',
    fieldLabel: 'shrink-0 font-medium whitespace-nowrap text-accent-strong',
    value: 'px-2.5',
  },
});

export function FilterChipSummary({
  label,
  operation,
  value,
  className,
}: {
  label: string;
  operation?: string;
  value?: ReactNode;
  className?: string;
}) {
  const styles = summaryStyles();
  return (
    <ChipGroup className={lightGroupStyles({ className })}>
      <Chip
        left="straight"
        right="straight"
        size="lg"
        className={lightChipStyles()}
      >
        <ChipSegment className={styles.field()}>
          <Icon
            name={IconName.ListFilter}
            size="xs"
            className={styles.fieldIcon()}
          />
          <span className={styles.fieldLabel()}>{label}</span>
        </ChipSegment>
        {operation && (
          <ChipSegment
            className={lightOperationStyles({ appearance: 'segments' })}
          >
            {operation}
          </ChipSegment>
        )}
        {value && (
          <ChipSegment className={styles.value()}>
            <span className={lightValueStyles({ appearance: 'segments' })}>
              {value}
            </span>
          </ChipSegment>
        )}
      </Chip>
    </ChipGroup>
  );
}
