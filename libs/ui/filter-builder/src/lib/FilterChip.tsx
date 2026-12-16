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
import { SegmentedControl } from '@restate/ui-tabs';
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
  useMemo,
  useState,
} from 'react';
import { Form } from 'react-router';
import { DateFilterEditor } from './DateFilterEditor';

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
  base: 'min-w-xs!',
});

const operationHeaderStyles = tv({
  base: 'flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-1 pt-1 pb-1.5',
});

const selectAllStyles = tv({
  base: 'text-xs',
  variants: {
    isInHeader: {
      true: 'px-2',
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
  const submit = () => setTimeout(() => formRef?.current?.requestSubmit(), 0);
  const close = () => {
    finishNew();
    submit();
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
            onClick={() => {
              onRemove();
              submit();
            }}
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
            <ChipSegment className="gap-1 bg-accent-subtle px-1.5">
              <Icon
                name={IconName.ListFilter}
                size="xs"
                className="text-accent"
              />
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
                onClick={() => {
                  onRemove();
                  submit();
                }}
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
          onClick={() => {
            onRemove();
            submit();
          }}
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
  onUpdate,
  clause,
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
  const selectedOperations = useMemo(
    () => (clause.value.operation ? [clause.value.operation] : []),
    [clause.value.operation],
  );
  const [isOpen, setIsOpen] = useState(false);

  useEffect(() => {
    if (isNew) {
      setIsOpen(true);
    }
  }, [isNew]);

  const finish = () => {
    onClose?.();
    setIsOpen(false);
  };

  const close = () => {
    const isEmptyAnySelection =
      clause.type === 'STRING_LIST' &&
      (clause.value.operation === 'IN' || clause.value.operation === 'NOT_IN');
    if (!clause.isValid && (isNew || !isEmptyAnySelection)) {
      onRemove?.();
    }
    finish();
  };

  const canChangeOperation = clause.operations.length > 1;
  const changeOperation = (operation: QueryClauseOperationId) => {
    const requiresValue = queryClauseOperationRequiresValue(operation);
    const newClause = new QueryClause(clause.schema, {
      operation,
      ...(requiresValue && {
        value: clause.value.value,
      }),
      fieldValue: clause.value.fieldValue,
    });
    Promise.resolve(newClause.schema.loadOptions?.()).then(() =>
      onUpdate?.(newClause),
    );
  };
  const operationTabs = operationPicker === 'tabs' && canChangeOperation;
  const selectAll = clause.type === 'STRING_LIST' &&
    Number(clause.options?.length) > 1 && (
      <Button
        variant="icon"
        className={selectAllStyles({ isInHeader: operationTabs })}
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
  const title = canChangeOperation ? (
    clause.label
  ) : (
    <>
      {clause.label} <span className="font-mono">{clause.operationLabel}</span>
    </>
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
        className={chipPopoverStyles({ className: popoverClassName })}
      >
        <Form
          onSubmit={(event) => {
            event.preventDefault();
            close();
          }}
          onKeyDown={(event) => {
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
              {operationTabs ? (
                <div className={operationHeaderStyles()}>
                  <SegmentedControl
                    label={`${clause.label} operator`}
                    value={clause.value.operation ?? null}
                    options={clause.operations.map((operation) => ({
                      value: operation.value,
                      label: operation.label,
                      hint: operation.description,
                    }))}
                    onChange={changeOperation}
                  />
                  {selectAll}
                </div>
              ) : (
                <DropdownSection title={title}>
                  {canChangeOperation && (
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
                  )}
                </DropdownSection>
              )}
              {!operationTabs && selectAll}
              <DropdownSection>
                <ValueSelector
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
                onClick={() => {
                  onRemove();
                  finish();
                }}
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
  clause,
  onUpdate,
  renderOption,
}: {
  clause: QueryClause<QueryClauseType>;
  onUpdate?: (item: QueryClause<QueryClauseType>) => void;
  renderOption?: (
    option: QueryClauseOption,
    item: QueryClause<QueryClauseType>,
  ) => ReactNode;
}) {
  if (clause.type === 'STRING_LIST' && clause.options) {
    return (
      <DropdownMenu
        autoFocus
        selectable
        multiple
        selectedItems={clause.value.value as string[]}
        onSelect={(values) => {
          onUpdate?.(
            new QueryClause(
              { ...clause.schema, options: clause.options },
              { ...clause.value, value: Array.from(values as Set<string>) },
            ),
          );
        }}
        className="max-h-96"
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
        autoFocus
        label={clause.label}
        placeholder={clause.label}
        value={clause.value.value as string}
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
        value={clause.value.value as number}
        onChange={(value) => {
          onUpdate?.(
            new QueryClause(clause.schema, { ...clause.value, value }),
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
