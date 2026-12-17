import {
  useCallback,
  useEffect,
  useState,
  KeyboardEvent,
  useId,
  ComponentType,
  ReactNode,
  RefObject,
  PropsWithChildren,
  useRef,
  useLayoutEffect,
  useMemo,
} from 'react';
import {
  ComboBox,
  ComboBoxProps as RACComboBoxProps,
  Key,
  Input as AriaInput,
  Label,
  InputProps,
} from 'react-aria-components';
import { ListData } from 'react-stately';
import {
  FocusScope,
  type Placement,
  useCollator,
  useFilter,
  useFocusManager,
} from 'react-aria';
import { ListBox, ListBoxItem, ListBoxSection } from '@restate/ui-listbox';
import { LabeledGroup } from './LabeledGroup';
import { tv } from '@restate/util-styles';
import { Button } from '@restate/ui-button';
import { Icon, IconName } from '@restate/ui-icons';
import {
  Popover,
  PopoverContent,
  PopoverOverlay,
  PopoverTrigger,
} from '@restate/ui-popover';
import { focusRing } from '@restate/ui-focus';
import { mergeRefs, useObjectRef } from 'react-aria';

const tagStyles = tv({
  extend: focusRing,
  base: 'flex max-w-fit cursor-default items-center gap-x-1 rounded-md border bg-surface/90 py-0.5 pl-1.5 text-xs font-medium text-primary shadow-xs outline-0 transition',
});
function DefaultTag<
  T extends {
    id: Key;
    textValue: string;
  },
>({ item, onRemove }: { item: T; onRemove?: VoidFunction }) {
  return (
    <div className={tagStyles()}>
      {item.textValue}
      <Button
        aria-label={`Remove ${item.textValue}`}
        onClick={onRemove}
        variant="icon"
      >
        <Icon name={IconName.X} size="xs" />
      </Button>
    </div>
  );
}

function DefaultMenuTrigger() {
  return null;
}

interface MultiSelectTagProps<T extends object> {
  item: T;
  onRemove?: VoidFunction;
  onUpdate?: (newValue: T) => void;
  formRef?: RefObject<HTMLFormElement | null>;
}

function MultiSelectTag<T extends object>({
  render,
  ...props
}: MultiSelectTagProps<T> & {
  render: (props: MultiSelectTagProps<T>) => ReactNode;
}) {
  return render(props);
}

export interface MultiSelectProps<T extends object> extends Omit<
  RACComboBoxProps<T>,
  | 'children'
  | 'validate'
  | 'allowsEmptyCollection'
  | 'inputValue'
  | 'selectedKey'
  | 'inputValue'
  | 'className'
  | 'value'
  | 'onSelectionChange'
  | 'onInputChange'
> {
  items: Array<T>;
  selectedList: ListData<T>;
  className?: string;
  inputClassName?: string;
  tagGroupClassName?: string;
  popoverClassName?: string;
  optionClassName?: string;
  onItemAdd?: (key: Key, value?: string) => void;
  onItemRemove?: (key: Key) => void;
  onItemUpdated?: (key: Key) => void;
  onInputSubmit?: (value: string) => boolean;
  renderOption?: (item: T) => ReactNode;
  renderEmptyState?: (inputValue: string) => React.ReactNode;
  inputSubmitLabel?: (inputValue: string) => string | undefined;
  children?: (props: MultiSelectTagProps<T>) => ReactNode;
  MenuTrigger?: ComponentType<unknown>;
  label: string;
  placeholder?: string;
  compactPlaceholder?: string;
  ref?: RefObject<HTMLInputElement | null>;
  prefix?: ReactNode;
  inputPrefix?: ReactNode;
  disabled?: boolean;
  multiple?: boolean;
  canRemoveItem?: (key: Key) => boolean;
  isItemHidden?: (key: Key) => boolean;
  tagsPlacement?: 'inside' | 'outside' | 'after';
  tagAction?: ReactNode;
  maxVisibleTags?: number | 'auto';
  tagOverflowStrategy?: 'partial' | 'all' | 'fit';
  overflowItemLabel?: string;
  overflowPrefix?: ReactNode;
  overflowClassName?: string;
  popoverPlacement?: Placement;
  showSectionTitle?: boolean;
}

const multiSelectStyles = tv({
  base: 'relative flex flex-row flex-wrap items-center',
  variants: {
    tagsPlacement: {
      inside:
        'has-[input[data-invalid=true]]:border-destructive rounded-lg border has-[input[data-focused=true]]:border-accent-strong has-[input[data-focused=true]]:ring-1 has-[input[data-focused=true]]:ring-focus has-[input[data-invalid=true][data-focused=true]]:border-accent-strong',
      outside: 'flex-nowrap gap-1.5',
      after: 'flex-nowrap gap-1.5',
    },
  },
});

const comboBoxStyles = tv({
  base: 'group flex flex-1',
  variants: {
    tagsPlacement: {
      inside: '',
      after: 'min-w-0',
      outside:
        'has-[input[data-invalid=true]]:border-destructive min-w-48 rounded-lg border has-[input[data-focused=true]]:border-accent-strong has-[input[data-focused=true]]:ring-1 has-[input[data-focused=true]]:ring-focus has-[input[data-invalid=true][data-focused=true]]:border-accent-strong',
    },
  },
});

const tagGroupStyles = tv({
  base: 'hidden max-w-full flex-wrap gap-1.5 has-[>*]:flex',
  variants: {
    tagsPlacement: {
      inside: 'px-1 py-1',
      outside: 'flex-nowrap',
      after: 'min-w-0 flex-nowrap items-center',
    },
    adaptive: {
      true: 'shrink-0',
      false: '',
    },
  },
});

const popoverStyles = tv({
  base: 'flex w-(--trigger-width) min-w-fit flex-col bg-overlay/90 p-0',
});

function getEditedTag(tagGroup: HTMLElement) {
  return (
    tagGroup
      .querySelector('[data-multi-combobox-tag] [aria-expanded=true]')
      ?.closest<HTMLElement>('[data-multi-combobox-tag]') ?? undefined
  );
}

const inputStyles = tv({
  base: 'min-h-8.5 w-full min-w-0 border-0! bg-transparent py-1.5 pr-2 pl-0 text-sm text-current shadow-none! ring-0! outline-none!',
});

const tagActionStyles = tv({
  base: 'flex shrink-0 items-center',
});

const overflowStyles = tv({
  base: 'flex h-6.5 shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-xs text-tertiary',
});

const overflowMeasureStyles = tv({
  base: 'pointer-events-none invisible absolute flex h-6.5 items-center gap-1 rounded-lg border border-transparent px-2 py-1 text-xs',
});

export function FormFieldMultiCombobox<
  T extends {
    id: Key;
    textValue: string;
    allowCustomValue?: boolean;
    disabled?: boolean;
    group?: string;
  },
>({
  label,
  items,
  selectedList,
  onItemRemove,
  onItemAdd,
  onItemUpdated,
  onInputSubmit,
  renderOption,
  className,
  inputClassName,
  tagGroupClassName,
  popoverClassName,
  optionClassName,
  name,
  renderEmptyState,
  inputSubmitLabel,
  children = DefaultTag,
  MenuTrigger = DefaultMenuTrigger,
  placeholder,
  compactPlaceholder,
  ref,
  prefix,
  inputPrefix,
  disabled,
  multiple,
  canRemoveItem,
  isItemHidden,
  tagsPlacement = 'inside',
  tagAction,
  maxVisibleTags,
  tagOverflowStrategy = 'partial',
  overflowItemLabel = 'item',
  overflowPrefix,
  overflowClassName,
  popoverPlacement,
  showSectionTitle = true,
  ...props
}: MultiSelectProps<T>) {
  const { contains } = useFilter({ sensitivity: 'base' });
  const collator = useCollator({ sensitivity: 'base' });

  const selectedKeys = useMemo(
    () => selectedList.items.map((item) => item.id),
    [selectedList.items],
  );
  const tagItems = useMemo(
    () =>
      isItemHidden
        ? selectedList.items.filter((item) => !isItemHidden(item.id))
        : selectedList.items,
    [isItemHidden, selectedList.items],
  );
  const inputRef = useRef<HTMLInputElement | null>(null);
  const formRef = useRef<HTMLFormElement | null>(null);
  useEffect(() => {
    formRef.current = inputRef.current?.closest('form') ?? null;
  }, []);
  const listBoxRef = useRef<HTMLDivElement | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const tagGroupRef = useRef<HTMLDivElement | null>(null);
  const tagActionRef = useRef<HTMLDivElement | null>(null);
  const comboBoxRef = useRef<HTMLDivElement | null>(null);
  const placeholderMeasureRef = useRef<HTMLSpanElement | null>(null);
  const [isPlaceholderClipped, setIsPlaceholderClipped] = useState(false);
  const overflowMeasureRef = useRef<HTMLSpanElement | null>(null);
  const tagWidthCacheRef = useRef(new Map<string, number>());
  const [editedTag, setEditedTag] = useState<{
    key: string;
    maxWidth: number;
  }>();
  const [automaticMaxVisibleTags, setAutomaticMaxVisibleTags] = useState(
    tagItems.length,
  );
  const inputRefObject = useObjectRef(mergeRefs(inputRef, ref));

  const filter = useCallback(
    (item: T, filterText: string) => {
      if (item.allowCustomValue) {
        return Boolean(filterText);
      }
      return (
        !selectedKeys.includes(item.id) && contains(item.textValue, filterText)
      );
    },
    [contains, selectedKeys],
  );

  const [fieldState, setFieldState] = useState<{
    selectedKey: Key | null;
    inputValue: string;
  }>({
    selectedKey: null,
    inputValue: '',
  });
  const availableItems = useMemo(
    () => items.filter((item) => filter(item, fieldState.inputValue)),
    [fieldState.inputValue, filter, items],
  );

  const enterLabel =
    !availableItems.length && fieldState.inputValue.trim() && onInputSubmit
      ? inputSubmitLabel?.(fieldState.inputValue.trim())
      : undefined;
  const onRemove = useCallback(
    (key: Key) => {
      if (canRemoveItem && !canRemoveItem?.(key)) {
        return;
      }

      selectedList.remove(key);
      setFieldState({
        inputValue: '',
        selectedKey: null,
      });
      onItemRemove?.(key);
      setTimeout(() => {
        inputRefObject?.current?.focus();
      });
    },
    [selectedList, onItemRemove, inputRefObject, canRemoveItem],
  );

  const onUpdate = useCallback(
    (newValue: T) => {
      selectedList.update(newValue.id, newValue);
      setFieldState({
        inputValue: '',
        selectedKey: null,
      });
      onItemUpdated?.(newValue.id);
    },
    [onItemUpdated, selectedList],
  );

  const onSelectionChange = useCallback(
    (id: Key | null) => {
      if (!id) {
        return;
      }

      const item = availableItems.find((item) => item.id === id);

      if (!item || item.disabled) {
        return;
      }

      if (!selectedKeys.includes(id)) {
        selectedList.append(item);
        const inputValue = fieldState.inputValue;
        setFieldState({
          inputValue: '',
          selectedKey: id,
        });
        onItemAdd?.(id, inputValue);
      }
    },
    [
      availableItems,
      fieldState.inputValue,
      onItemAdd,
      selectedKeys,
      selectedList,
    ],
  );

  const onInputChange = (value: string) => {
    setFieldState((prevState) => ({
      inputValue: value,
      selectedKey: value === '' ? null : prevState.selectedKey,
    }));
  };

  const deleteLast = useCallback(() => {
    const item = tagItems.findLast(
      ({ id }) => !canRemoveItem || canRemoveItem(id),
    );
    if (item) onRemove(item.id);
  }, [tagItems, canRemoveItem, onRemove]);

  const onKeyDownCapture = useCallback(
    (e: KeyboardEvent<HTMLInputElement>) => {
      if (e.key === 'Backspace' && fieldState.inputValue === '') {
        deleteLast();
      }
      if (e.key === 'Enter' && !(e.metaKey || e.ctrlKey)) {
        const focusedOption = listBoxRef.current?.querySelector(
          '[role=option][data-focused=true]',
        );
        const typedText = fieldState.inputValue.trim();
        const namedItem = availableItems.find(
          (item) =>
            !item.allowCustomValue &&
            collator.compare(item.textValue, typedText) === 0,
        );
        if (
          !focusedOption &&
          !namedItem &&
          fieldState.inputValue &&
          onInputSubmit?.(fieldState.inputValue)
        ) {
          setFieldState({ inputValue: '', selectedKey: null });
          e.preventDefault();
          return;
        }
        const candidate =
          namedItem ??
          availableItems.find(
            (item) =>
              !item.disabled &&
              (!item.allowCustomValue || availableItems.length === 1),
          );
        const optionsCount =
          listBoxRef.current?.querySelectorAll('[role=option]').length;

        // TODO: revisit items with allowCustomValues
        // They always appear as an option and break validation
        if (!focusedOption && Number(optionsCount) > 0) {
          e.preventDefault();
          if (candidate) onSelectionChange(candidate.id);
        }
      }
    },
    [
      availableItems,
      collator,
      deleteLast,
      fieldState.inputValue,
      onInputSubmit,
      onSelectionChange,
    ],
  );

  const hasTagAction = Boolean(tagAction);
  const tagGroupId = useId();
  const labelId = useId();
  const updateAutomaticMaxVisibleTags = useCallback(() => {
    if (maxVisibleTags !== 'auto') {
      return;
    }

    const root = rootRef.current;
    const tagGroup = tagGroupRef.current;
    const comboBox = comboBoxRef.current;
    const measure = placeholderMeasureRef.current;
    const input = inputRef.current;
    if (measure && input) {
      setIsPlaceholderClipped(measure.scrollWidth > input.clientWidth);
    }
    const overflowMeasure = overflowMeasureRef.current;
    const view = root?.ownerDocument.defaultView;
    if (!root || !tagGroup || !comboBox || !overflowMeasure || !view) {
      return;
    }

    tagGroup
      .querySelectorAll<HTMLElement>('[data-multi-combobox-tag]')
      .forEach((element) => {
        const key = element.dataset.multiComboboxTag;
        if (key) {
          tagWidthCacheRef.current.set(
            key,
            element.getBoundingClientRect().width,
          );
        }
      });

    const widths = tagItems.map((item) =>
      tagWidthCacheRef.current.get(String(item.id)),
    );
    if (widths.some((width) => width === undefined)) {
      setAutomaticMaxVisibleTags(tagItems.length);
      return;
    }

    const rootStyle = view.getComputedStyle(root);
    const tagGroupStyle = view.getComputedStyle(tagGroup);
    const comboBoxStyle = view.getComputedStyle(comboBox);
    const outerGap = parseCssPixels(rootStyle.columnGap);
    const tagGap = parseCssPixels(tagGroupStyle.columnGap);
    const inputMinimumWidth = parseCssPixels(comboBoxStyle.minWidth);
    const action = hasTagAction ? tagActionRef.current : null;
    const padding =
      parseCssPixels(rootStyle.paddingLeft) +
      parseCssPixels(rootStyle.paddingRight);
    const actionWidth = action
      ? action.getBoundingClientRect().width + outerGap
      : 0;
    const availableWidth = Math.max(
      root.clientWidth - padding - inputMinimumWidth - outerGap - actionWidth,
      0,
    );
    const nextMaxVisibleTags = getAdaptiveVisibleTagCount(
      widths as number[],
      availableWidth,
      overflowMeasure.getBoundingClientRect().width,
      tagGap,
      tagOverflowStrategy,
    );
    const editedElement = getEditedTag(tagGroup);
    const editedKey = editedElement?.dataset.multiComboboxTag;
    const editedMaxWidth = editedElement
      ? Math.floor(
          availableWidth -
            tagGroup.getBoundingClientRect().width +
            editedElement.getBoundingClientRect().width,
        )
      : undefined;
    setEditedTag((current) =>
      editedKey === undefined || editedMaxWidth === undefined
        ? undefined
        : current?.key === editedKey && current.maxWidth === editedMaxWidth
          ? current
          : { key: editedKey, maxWidth: editedMaxWidth },
    );
    const editedIndex = tagItems.findIndex(
      (item) => String(item.id) === editedKey,
    );
    const hidesEditedTag =
      editedIndex !== -1 && nextMaxVisibleTags < tagItems.length - editedIndex;

    setAutomaticMaxVisibleTags((current) =>
      current === nextMaxVisibleTags || hidesEditedTag
        ? current
        : nextMaxVisibleTags,
    );
  }, [maxVisibleTags, tagItems, tagOverflowStrategy, hasTagAction]);

  useLayoutEffect(() => {
    updateAutomaticMaxVisibleTags();
  }, [
    automaticMaxVisibleTags,
    editedTag,
    placeholder,
    compactPlaceholder,
    updateAutomaticMaxVisibleTags,
  ]);

  useEffect(() => {
    if (maxVisibleTags !== 'auto') {
      return;
    }

    const root = rootRef.current;
    const tagGroup = tagGroupRef.current;
    const view = root?.ownerDocument.defaultView;
    if (!root || !tagGroup || !view?.ResizeObserver) {
      return;
    }

    const observer = new view.ResizeObserver(updateAutomaticMaxVisibleTags);
    observer.observe(root);
    if (placeholderMeasureRef.current) {
      observer.observe(placeholderMeasureRef.current);
      if (inputRef.current) observer.observe(inputRef.current);
    }
    observer.observe(tagGroup);
    if (comboBoxRef.current) observer.observe(comboBoxRef.current);
    if (tagActionRef.current) observer.observe(tagActionRef.current);
    tagGroup
      .querySelectorAll<HTMLElement>('[data-multi-combobox-tag]')
      .forEach((element) => observer.observe(element));
    const editObserver = new view.MutationObserver(
      updateAutomaticMaxVisibleTags,
    );
    editObserver.observe(tagGroup, {
      subtree: true,
      attributeFilter: ['aria-expanded'],
    });
    return () => {
      observer.disconnect();
      editObserver.disconnect();
    };
  }, [
    automaticMaxVisibleTags,
    maxVisibleTags,
    compactPlaceholder,
    updateAutomaticMaxVisibleTags,
  ]);

  const resolvedMaxVisibleTags =
    maxVisibleTags === 'auto' ? automaticMaxVisibleTags : maxVisibleTags;
  const { visibleItems, hiddenItems } = partitionVisibleTags(
    tagItems,
    resolvedMaxVisibleTags,
  );
  const areAllTagsCollapsed =
    hiddenItems.length > 0 && visibleItems.length === 0;
  const renderTag = children;
  const optionList = availableItems.filter(
    (item) => !item.allowCustomValue || availableItems.length === 1,
  );
  const renderOptionItem = (item: T) => (
    <ListBoxItem
      value={String(item.id)}
      key={item.id}
      disabled={item.disabled}
      className={optionClassName}
    >
      {item.allowCustomValue
        ? fieldState.inputValue
        : (renderOption?.(item) ?? item.textValue)}
    </ListBoxItem>
  );
  const optionItems = optionList.map(renderOptionItem);
  const optionGroups = optionList.some((item) => item.group)
    ? optionList.reduce<{ title?: string; items: T[] }[]>((groups, item) => {
        const last = groups.at(-1);
        if (last && last.title === item.group) {
          last.items.push(item);
        } else {
          groups.push({ title: item.group, items: [item] });
        }
        return groups;
      }, [])
    : undefined;

  const comboBox = (
    <ComboBox
      ref={comboBoxRef}
      {...props}
      allowsEmptyCollection
      menuTrigger="focus"
      className={comboBoxStyles({
        tagsPlacement,
        className: inputClassName,
      })}
      items={availableItems}
      selectedKey={fieldState.selectedKey}
      inputValue={fieldState.inputValue}
      onSelectionChange={onSelectionChange}
      onInputChange={onInputChange}
      aria-labelledby={labelId}
      isDisabled={disabled}
    >
      <div className={'inline-flex flex-1 items-center gap-1 px-0 pl-1'}>
        {inputPrefix}
        <MenuTrigger />
        <InputWithFocusManager
          ref={inputRefObject}
          className={inputStyles()}
          onBlur={() => {
            setFieldState({
              inputValue: '',
              selectedKey: null,
            });
          }}
          aria-describedby={tagGroupId}
          onKeyDownCapture={onKeyDownCapture}
          placeholder={
            isPlaceholderClipped && compactPlaceholder
              ? compactPlaceholder
              : placeholder
          }
          type="search"
        />
        {enterLabel && (
          <span
            role="status"
            className="shrink-0 pr-1 text-xs whitespace-nowrap text-subtle @max-[19rem]/filters:sr-only"
          >
            {enterLabel} ↵
          </span>
        )}
      </div>

      {availableItems.length > 0 && (
        <PopoverOverlay
          placement={popoverPlacement}
          className={popoverStyles({ className: popoverClassName })}
        >
          {multiple || selectedKeys.length === 0 ? (
            <ListBox
              multiple
              selectable
              className="max-h-[inherit] overflow-auto overscroll-contain border-none p-1 outline-0"
              ref={listBoxRef}
            >
              {optionGroups ? (
                optionGroups.map((group, index) => (
                  <ListBoxSection
                    key={group.title ?? index}
                    title={group.title}
                  >
                    {group.items.map(renderOptionItem)}
                  </ListBoxSection>
                ))
              ) : showSectionTitle ? (
                <ListBoxSection title={label}>{optionItems}</ListBoxSection>
              ) : (
                optionItems
              )}
            </ListBox>
          ) : (
            <div className="flex items-center gap-1.5 px-4 py-2 text-sm text-muted">
              You can apply only one filter at a time.
            </div>
          )}
          {items.some((item) => item.allowCustomValue) && (
            <div className="mb-2 -translate-y-1 px-5 text-xs text-subtle">
              Select an option or enter a custom value.
            </div>
          )}
        </PopoverOverlay>
      )}
    </ComboBox>
  );
  const inputFirst = tagsPlacement === 'after';
  const hideDuringEdit =
    inputFirst && editedTag ? '@max-[20rem]/filters:hidden' : '';
  return (
    <FocusScope>
      <LabeledGroup
        ref={rootRef}
        id={labelId}
        className={multiSelectStyles({ tagsPlacement, className })}
      >
        <Label className="sr-only">{label}</Label>

        {maxVisibleTags === 'auto' && compactPlaceholder && placeholder && (
          <span
            aria-hidden="true"
            ref={placeholderMeasureRef}
            className="invisible absolute max-w-full overflow-hidden pr-6 text-sm whitespace-nowrap"
          >
            {placeholder}
          </span>
        )}
        {inputFirst && comboBox}
        <TagFocusManager
          ref={tagGroupRef}
          className={tagGroupStyles({
            tagsPlacement,
            adaptive: maxVisibleTags === 'auto',
            className: tagGroupClassName,
          })}
          id={tagGroupId}
        >
          {prefix}
          {visibleItems.map((item) => (
            <RemoveTagWithKeyboard
              key={item.id}
              tagKey={item.id}
              maxWidth={
                editedTag?.key === String(item.id)
                  ? editedTag.maxWidth
                  : undefined
              }
              onRemove={onRemove.bind(null, item.id)}
            >
              <MultiSelectTag
                render={renderTag}
                item={item}
                onRemove={onRemove.bind(null, item.id)}
                onUpdate={onUpdate}
                formRef={formRef}
              />
            </RemoveTagWithKeyboard>
          ))}
          {maxVisibleTags === 'auto' && tagItems.length > 0 && (
            <span
              ref={overflowMeasureRef}
              aria-hidden="true"
              className={overflowMeasureStyles({
                className: overflowClassName,
              })}
            >
              {overflowPrefix}
              {tagOverflowStrategy !== 'all' ? '+' : ''}
              {tagItems.length}
              <span
                className={
                  inputFirst ? '@max-[16rem]/filters:sr-only' : undefined
                }
              >
                {overflowItemLabel}
                {tagItems.length === 1 ? '' : 's'}
              </span>
              <Icon name={IconName.ChevronsUpDown} size="sm" />
            </span>
          )}
          {hiddenItems.length > 0 && (
            <Popover>
              <PopoverTrigger>
                <Button
                  type="button"
                  variant="secondary"
                  aria-label={
                    areAllTagsCollapsed
                      ? `${hiddenItems.length} active ${overflowItemLabel}${hiddenItems.length === 1 ? '' : 's'}`
                      : `${hiddenItems.length} more ${overflowItemLabel}${hiddenItems.length === 1 ? '' : 's'}`
                  }
                  className={overflowStyles({
                    className: [overflowClassName, hideDuringEdit],
                  })}
                >
                  {overflowPrefix}
                  {areAllTagsCollapsed ? '' : '+'}
                  {hiddenItems.length}
                  <span
                    className={
                      inputFirst ? '@max-[16rem]/filters:sr-only' : undefined
                    }
                  >
                    {overflowItemLabel}
                    {hiddenItems.length === 1 ? '' : 's'}
                  </span>
                  <Icon name={IconName.ChevronsUpDown} size="sm" />
                </Button>
              </PopoverTrigger>
              <PopoverContent
                placement="bottom start"
                className="w-fit max-w-[calc(100vw-2rem)] p-1"
              >
                <div className="flex flex-col items-start gap-1.5 p-1">
                  {hiddenItems.map((item) => (
                    <RemoveTagWithKeyboard
                      key={item.id}
                      tagKey={item.id}
                      onRemove={onRemove.bind(null, item.id)}
                    >
                      <MultiSelectTag
                        render={renderTag}
                        item={item}
                        onRemove={onRemove.bind(null, item.id)}
                        onUpdate={onUpdate}
                        formRef={formRef}
                      />
                    </RemoveTagWithKeyboard>
                  ))}
                </div>
              </PopoverContent>
            </Popover>
          )}
        </TagFocusManager>
        {!inputFirst && comboBox}
        {tagAction && (
          <div
            className={tagActionStyles({ className: hideDuringEdit })}
            ref={tagActionRef}
          >
            {tagAction}
          </div>
        )}
      </LabeledGroup>

      {name && (
        <>
          {selectedKeys.map((key) => (
            <input hidden name={name} value={key} readOnly key={key} />
          ))}
        </>
      )}
    </FocusScope>
  );
}

export function partitionVisibleTags<T>(items: T[], maxVisibleTags?: number) {
  if (maxVisibleTags === undefined || items.length <= maxVisibleTags) {
    return { visibleItems: items, hiddenItems: [] as T[] };
  }
  const splitIndex = Math.max(items.length - Math.max(maxVisibleTags, 0), 0);
  return {
    visibleItems: items.slice(splitIndex),
    hiddenItems: items.slice(0, splitIndex),
  };
}

export function getAdaptiveVisibleTagCount(
  tagWidths: number[],
  availableWidth: number,
  overflowWidth: number,
  gap: number,
  overflowStrategy: 'partial' | 'all' | 'fit' = 'partial',
) {
  if (tagWidths.length === 0) {
    return 0;
  }

  const allTagsWidth =
    tagWidths.reduce((total, width) => total + width, 0) +
    gap * Math.max(tagWidths.length - 1, 0);
  if (allTagsWidth <= availableWidth) {
    return tagWidths.length;
  }
  if (overflowStrategy === 'all') {
    return 0;
  }

  let visibleCount = 0;
  let usedWidth = overflowWidth;
  for (let index = tagWidths.length - 1; index >= 0; index -= 1) {
    const width = tagWidths[index];
    if (width === undefined || usedWidth + gap + width > availableWidth) {
      break;
    }
    usedWidth += gap + width;
    visibleCount += 1;
  }
  return overflowStrategy === 'fit' ? visibleCount : Math.max(visibleCount, 1);
}

function parseCssPixels(value: string) {
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function TagFocusManager({
  children,
  id,
  className,
  ref,
}: PropsWithChildren<{
  className?: string;
  id?: string;
  ref?: RefObject<HTMLDivElement | null>;
}>) {
  const focusManager = useFocusManager();
  const onKeyDown = (e: KeyboardEvent) => {
    switch (e.key) {
      case 'ArrowRight':
        focusManager?.focusNext({ wrap: true });
        break;
      case 'ArrowLeft':
        focusManager?.focusPrevious({ wrap: true });
        break;
    }
  };

  return (
    <div
      ref={ref}
      onKeyDown={onKeyDown}
      id={id}
      className={className}
      data-multi-combobox-tags=""
    >
      {children}
    </div>
  );
}

function RemoveTagWithKeyboard({
  children,
  onRemove,
  tagKey,
  maxWidth,
}: PropsWithChildren<{
  onRemove?: VoidFunction;
  tagKey: Key;
  maxWidth?: number;
}>) {
  const onKeyDown = (e: KeyboardEvent) => {
    switch (e.key) {
      case 'Backspace':
        onRemove?.();
        break;
    }
  };

  return (
    <div
      data-multi-combobox-tag={String(tagKey)}
      className="inline-flex max-w-full min-w-0 shrink-0"
      style={maxWidth === undefined ? undefined : { maxWidth }}
      onKeyDown={onKeyDown}
    >
      {children}
    </div>
  );
}

function InputWithFocusManager({
  onKeyDownCapture,
  ...props
}: Pick<
  InputProps,
  'onBlur' | 'className' | 'onKeyDownCapture' | 'placeholder' | 'type'
> & { ref?: RefObject<HTMLInputElement | null> }) {
  const focusManager = useFocusManager();

  const onKeyDownCaptureInner = useCallback(
    (e: KeyboardEvent<HTMLInputElement>) => {
      onKeyDownCapture?.(e);

      switch (e.key) {
        case 'ArrowRight':
          if (
            e.currentTarget.selectionStart === e.currentTarget.value.length &&
            e.currentTarget.selectionEnd === e.currentTarget.value.length
          ) {
            focusManager?.focusNext({ wrap: true });
          }
          break;
        case 'ArrowLeft':
          if (
            e.currentTarget.selectionStart === 0 &&
            e.currentTarget.selectionEnd === 0
          ) {
            focusManager?.focusPrevious({ wrap: true });
          }
          break;
      }
    },
    [focusManager, onKeyDownCapture],
  );
  return <AriaInput {...props} onKeyDownCapture={onKeyDownCaptureInner} />;
}
