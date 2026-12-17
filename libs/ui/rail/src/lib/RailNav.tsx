import {
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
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
import { sidebarSubLinkStyles } from '@restate/ui-layout';
import { Link } from '@restate/ui-link';
import { Skeleton } from '@restate/ui-loading';
import { tv } from '@restate/util-styles';
import {
  HiddenRailSelection,
  matchesRailSearch,
  RailSearchButton,
  RailSearchField,
  useRailSearch,
} from './RailSearch';
import { RailSection, type RailSectionProps } from './RailSection';

export interface RailNavItem {
  id: string;
  label: string;
  href: string;
  hint?: string;
  leading?: ReactNode;
  isNested?: boolean;
}

export interface RailNavGroup {
  id: string;
  title: string;
  items: RailNavItem[];
}

const linkStyles = tv({
  extend: sidebarSubLinkStyles,
  base: 'h-7 w-full gap-1.5',
});

const styles = tv({
  slots: {
    root: 'contents',
    list: 'flex min-w-0 flex-col gap-px',
    nested:
      'relative flex min-w-0 pl-4 before:pointer-events-none before:absolute before:-top-px before:bottom-0 before:left-3 before:border-l before:border-tint-subtle',
    label: 'min-w-0 flex-1 truncate',
    parent: 'flex min-w-0 items-center gap-0.5',
    chevron: 'h-6 w-6 shrink-0 rounded-md text-subtle hover:text-tertiary',
    chevronIcon: 'h-3.5 w-3.5 shrink-0 transition-transform duration-200',
    empty: 'px-2.5 py-1 text-0.5xs text-subtle',
    loadingRow: 'flex h-7 items-center px-2.5',
    picker:
      'max-w-full min-w-0 self-start max-[28rem]:w-full max-[28rem]:shrink max-[28rem]:justify-between',
    pickerLabel: 'min-w-0 truncate',
    pickerItem: 'min-w-0 truncate',
  },
  variants: {
    isNested: {
      true: { pickerItem: 'pl-3' },
    },
    isExpanded: {
      true: { chevronIcon: 'rotate-90' },
    },
  },
});

const LOADING_WIDTHS = ['w-28', 'w-20', 'w-24'] as const;

const loadingLabelStyles = tv({ base: 'h-3' });

function moveFocus(event: KeyboardEvent<HTMLElement>) {
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
  const links = Array.from(
    event.currentTarget.querySelectorAll<HTMLElement>('a[href]'),
  );
  const index = links.indexOf(document.activeElement as HTMLElement);
  if (index < 0) return;
  const next = links[index + (event.key === 'ArrowDown' ? 1 : -1)];
  if (!next) return;
  event.preventDefault();
  next.focus();
}

function revealInRail(element: HTMLElement | null) {
  const scroller = element?.closest<HTMLElement>('[data-rail-scroll]');
  if (!element || !scroller) return;
  const link = element.getBoundingClientRect();
  const view = scroller.getBoundingClientRect();
  if (link.top < view.top) {
    scroller.scrollTop -= view.top - link.top;
  } else if (link.bottom > view.bottom) {
    scroller.scrollTop += link.bottom - view.bottom;
  }
}

function RailNavLink({
  item,
  isSelected,
  isExpanded,
  onSelect,
  onToggle,
}: {
  item: RailNavItem;
  isSelected: boolean;
  isExpanded?: boolean;
  onSelect?: (id: string) => void;
  onToggle: () => void;
}) {
  const s = styles({ isExpanded });
  const link = (
    <Link
      href={item.href}
      preserveQueryParams={false}
      aria-current={isSelected ? 'page' : undefined}
      className={linkStyles({ isActive: isSelected })}
      onClick={() => onSelect?.(item.id)}
    >
      {item.leading}
      <span className={s.label()} title={item.hint ?? item.label}>
        {item.label}
      </span>
    </Link>
  );
  if (item.isNested) return <div className={s.nested()}>{link}</div>;
  if (isExpanded === undefined) return link;
  return (
    <div className={s.parent()}>
      {link}
      <Button
        variant="icon"
        className={s.chevron()}
        aria-label={`${isExpanded ? 'Collapse' : 'Expand'} ${item.label}`}
        aria-expanded={isExpanded}
        onClick={onToggle}
      >
        <Icon
          name={IconName.ChevronRight}
          className={s.chevronIcon()}
          aria-hidden
        />
      </Button>
    </div>
  );
}

function getParentIds(groups: RailNavGroup[]) {
  const parentIds = new Map<string, string>();
  groups.forEach(({ items }) => {
    let parentId: string | undefined;
    items.forEach((item) => {
      if (!item.isNested) parentId = item.id;
      else if (parentId !== undefined) {
        parentIds.set(parentId, parentId);
        parentIds.set(item.id, parentId);
      }
    });
  });
  return parentIds;
}

function useExpandedParents(
  parentIds: ReadonlyMap<string, string>,
  selectedId: string | undefined,
) {
  const selectedParentId = parentIds.get(selectedId ?? '');
  const [revealedId, setRevealedId] = useState<string>();
  const [expandedIds, setExpandedIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const toggle = (id: string) =>
    setExpandedIds((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  if (revealedId !== selectedId) {
    setRevealedId(selectedId);
    if (selectedParentId !== undefined && !expandedIds.has(selectedParentId)) {
      toggle(selectedParentId);
    }
  }
  return { expandedIds, toggle };
}

export interface RailNavProps {
  variant?: RailSectionProps['variant'];
  groups: RailNavGroup[];
  selectedId?: string;
  isLoading?: boolean;
  searchLabel?: string;
  emptyLabel?: (query: string) => ReactNode;
  onSelect?: (id: string) => void;
}

export function RailNav({
  variant,
  groups,
  selectedId,
  isLoading,
  searchLabel,
  emptyLabel = (query) => <>Nothing matches “{query}”</>,
  onSelect,
}: RailNavProps) {
  const s = styles();
  const rootRef = useRef<HTMLDivElement>(null);
  const shownGroups = useMemo(
    () => groups.filter(({ items }) => items.length > 0),
    [groups],
  );
  const itemCount = shownGroups.reduce(
    (count, { items }) => count + items.length,
    0,
  );
  const search = useRailSearch(itemCount);
  const parentIds = useMemo(() => getParentIds(shownGroups), [shownGroups]);
  const { expandedIds, toggle } = useExpandedParents(parentIds, selectedId);

  useLayoutEffect(() => {
    revealInRail(
      rootRef.current?.querySelector<HTMLElement>('[aria-current="page"]') ??
        null,
    );
  }, [selectedId, itemCount]);

  if (isLoading && shownGroups.length === 0) {
    const title = groups[0]?.title ?? '';
    return (
      <RailSection variant={variant} title={title}>
        <div aria-hidden className={s.list()}>
          {LOADING_WIDTHS.map((width) => (
            <span key={width} className={s.loadingRow()}>
              <Skeleton className={loadingLabelStyles({ class: width })} />
            </span>
          ))}
        </div>
      </RailSection>
    );
  }

  const matches = shownGroups.map((group) => ({
    group,
    visible: group.items.filter(
      ({ id, label, isNested }) =>
        matchesRailSearch(label, search.query) &&
        (!isNested ||
          search.query !== '' ||
          id === selectedId ||
          expandedIds.has(parentIds.get(id) ?? id)),
    ),
  }));
  const hasMatches = matches.some(({ visible }) => visible.length > 0);

  return (
    <div ref={rootRef} className={s.root()} onKeyDown={moveFocus}>
      {matches.map(({ group, visible }, index) => {
        if (index > 0 && visible.length === 0) return null;
        return (
          <RailSection
            key={group.id}
            variant={variant}
            title={group.title}
            action={
              index === 0 && searchLabel ? (
                <RailSearchButton search={search} label={searchLabel} />
              ) : undefined
            }
          >
            {index === 0 && searchLabel && (
              <>
                <RailSearchField search={search} label={searchLabel} />
                <HiddenRailSelection
                  search={search}
                  count={
                    selectedId &&
                    !matches.some(({ visible }) =>
                      visible.some(({ id }) => id === selectedId),
                    )
                      ? 1
                      : 0
                  }
                />
              </>
            )}
            {visible.length > 0 && (
              <nav aria-label={group.title} className={s.list()}>
                {visible.map((item) => (
                  <RailNavLink
                    key={item.id}
                    item={item}
                    isSelected={item.id === selectedId}
                    isExpanded={
                      parentIds.get(item.id) === item.id
                        ? expandedIds.has(item.id)
                        : undefined
                    }
                    onSelect={onSelect}
                    onToggle={() => toggle(item.id)}
                  />
                ))}
              </nav>
            )}
            {index === 0 && !hasMatches && (
              <p className={s.empty()}>{emptyLabel(search.query)}</p>
            )}
          </RailSection>
        );
      })}
    </div>
  );
}

export interface RailNavPickerProps {
  groups: RailNavGroup[];
  selectedId?: string;
  'aria-label': string;
  onSelect?: (id: string) => void;
}

export function RailNavPicker({
  groups,
  selectedId,
  'aria-label': ariaLabel,
  onSelect,
}: RailNavPickerProps) {
  const s = styles();
  const shownGroups = groups.filter(({ items }) => items.length > 0);
  const selected = shownGroups
    .flatMap(({ items }) => items)
    .find(({ id }) => id === selectedId);
  if (shownGroups.length === 0) return null;
  return (
    <Dropdown>
      <DropdownTrigger>
        <Button
          variant="secondary"
          size="lg"
          aria-label={selected ? `${ariaLabel}: ${selected.label}` : ariaLabel}
          className={s.picker()}
        >
          <span className={s.pickerLabel()}>
            {selected?.label ?? ariaLabel}
          </span>
          <Icon name={IconName.ChevronsUpDown} size="sm" tone="subtle" />
        </Button>
      </DropdownTrigger>
      <DropdownPopover placement="bottom start">
        {shownGroups.map((group) => (
          <DropdownSection key={group.id} title={group.title}>
            <DropdownMenu
              selectable
              selectedItems={selectedId ? [selectedId] : []}
              onSelect={onSelect}
            >
              {group.items.map((item) => (
                <DropdownItem key={item.id} value={item.id} href={item.href}>
                  <span className={s.pickerItem({ isNested: item.isNested })}>
                    {item.label}
                  </span>
                </DropdownItem>
              ))}
            </DropdownMenu>
          </DropdownSection>
        ))}
      </DropdownPopover>
    </Dropdown>
  );
}
