import {
  createContext,
  use,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type {
  ComponentPropsWithoutRef,
  PropsWithChildren,
  ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import {
  Tab as AriaTab,
  TabList as AriaTabList,
  Tabs as AriaTabs,
  composeRenderProps,
} from 'react-aria-components';
import { useLocation, useSearchParams } from 'react-router';
import { focusRing } from '@restate/ui-focus';
import { tv } from '@restate/util-styles';
import {
  Dropdown,
  DropdownItem,
  DropdownMenu,
  DropdownPopover,
  DropdownTrigger,
} from '@restate/ui-dropdown';
import { Button } from '@restate/ui-button';
import type { LinkRouterOptions } from '@restate/ui-link';
import { Icon, IconName } from '@restate/ui-icons';
import { useScrollEdges } from '@restate/util-scroll-edges';

type ContentPanelSlotName = 'toolbar' | 'header';

export interface ContentPanelTab {
  id: string;
  label: ReactNode;
  menuLabel?: ReactNode;
  disabled?: boolean;
  href?: string;
  routerOptions?: LinkRouterOptions;
}

export interface ContentPanelTabs {
  items: ContentPanelTab[];
  defaultId?: string;
  queryParam?: string;
  stateParams?: (key: string) => boolean;
  selectedId?: string;
  onSelect?: (id: string) => void;
  // Cap the number of inline tabs at desktop sizes; remaining items collapse
  // into a "More" dropdown. If the selected tab isn't in the top N it's
  // promoted into the visible set so it's always reachable in one click.
  maxVisible?: number;
}

export function isTabStateParam(key: string) {
  return key.startsWith('filter_') || key.startsWith('sort') || key === 'scan';
}

const TAB_STATE_STORAGE_PREFIX = 'restate:content-panel-tab-state';

function tabStateStorageKey(pathname: string, queryParam: string, tab: string) {
  return `${TAB_STATE_STORAGE_PREFIX}:${pathname}:${queryParam}:${tab}`;
}

function readTabState(key: string) {
  try {
    return new URLSearchParams(window.sessionStorage.getItem(key) ?? '');
  } catch {
    return new URLSearchParams();
  }
}

function writeTabState(key: string, params: URLSearchParams) {
  try {
    if (params.toString()) {
      window.sessionStorage.setItem(key, params.toString());
    } else {
      window.sessionStorage.removeItem(key);
    }
  } catch {
    return;
  }
}

function pickParams(
  params: URLSearchParams,
  predicate: (key: string) => boolean,
) {
  const picked = new URLSearchParams();
  params.forEach((value, key) => {
    if (predicate(key)) picked.append(key, value);
  });
  return picked;
}

const ContentPanelContext = createContext<{
  getSlot: (slot: ContentPanelSlotName) => HTMLElement | null | undefined;
  setSlot: (slot: ContentPanelSlotName, element: HTMLElement | null) => void;
} | null>(null);

const styles = tv({
  slots: {
    root: 'relative isolate grid min-h-0 w-full flex-1 grid-cols-1 grid-rows-1 [--cp-content-top:calc(var(--cp-toolbar-top,0px)+var(--cp-sticky-area-height,0px)-var(--cp-toolbar-tuck,0px))] [--cp-section-pt:calc(var(--cp-sticky-area-height,0px)-var(--cp-toolbar-height,0px)+var(--cp-toolbar-tuck,0px))]',
    bodyCell:
      'col-start-1 row-start-1 mt-[calc(var(--cp-toolbar-height,0px)-var(--cp-toolbar-tuck,0px))] flex min-h-0 flex-col border-x border-default bg-subtle',
    stickyArea:
      'sticky top-[calc(var(--cp-toolbar-top,0px)-var(--cp-toolbar-tuck,0px))] z-30 col-start-1 row-start-1 flex flex-col self-start',
    toolbarSlot:
      'flex min-h-16 w-full items-end bg-canvas [padding-top:var(--cp-toolbar-tuck,0px)] has-[[data-cp-toolbar=search]]:min-h-0 has-[[data-cp-toolbar=search]]:px-3',

    cardFrame:
      'relative min-h-4 rounded-t-2xl border-x border-t border-default',
    headerSlot:
      'mx-2 mt-2 rounded-xl border border-default bg-linear-to-b from-(--sheen-emphasis)/70 to-muted/80 shadow-[inset_0_2px_0_0_--theme(--box-shadow-color-edge/95%),0_2px_5px_-1px_--theme(--box-shadow-color-default/8%),0_4px_10px_-3px_--theme(--box-shadow-color-default/6%)] backdrop-blur-3xl backdrop-saturate-200 supports-[-moz-appearance:none]:to-muted supports-[-moz-appearance:none]:backdrop-filter-none [&:empty]:hidden',
    body: 'relative flex min-h-0 flex-1 flex-col',
    sectionRoot: 'relative flex flex-col',
    sectionFade:
      'pointer-events-none sticky top-[calc(var(--cp-toolbar-top,0px)+var(--cp-toolbar-height,0px)-var(--cp-toolbar-tuck,0px))] z-10 -mb-8 h-8 bg-linear-to-b from-subtle from-[0.5rem] to-transparent backdrop-blur-lg backdrop-saturate-150 supports-[-moz-appearance:none]:backdrop-filter-none',
    sectionContent: 'flex-1 pt-[var(--cp-section-pt,0px)]',
    tabsWrapper:
      'relative flex min-h-16 w-full items-end gap-3 bg-canvas px-3 [padding-top:calc(var(--cp-toolbar-tuck,0px)+0.5rem)] max-md:flex-wrap-reverse max-md:items-start max-md:gap-y-2 max-md:has-[[data-cp-toolbar=split]]:grid max-md:has-[[data-cp-toolbar=split]]:grid-cols-[auto_minmax(0,1fr)] max-md:has-[[data-cp-toolbar=split]]:items-end max-md:has-[[data-cp-toolbar=split]]:gap-1.5',
    tabList: 'relative flex h-full max-w-full items-end gap-1 px-1',
    tabsToolbarSlot:
      'flex flex-1 items-end justify-end self-stretch pb-0 has-[form]:min-w-0 max-md:has-[[data-cp-toolbar=split]]:contents',
  },
  variants: {
    variant: {
      default: {
        stickyArea: 'has-[[data-cp-toolbar=search]]:@container/search-toolbar',
        tabsWrapper:
          '@max-[52rem]/search-toolbar:flex-wrap-reverse @max-[52rem]/search-toolbar:gap-y-0',
        tabsToolbarSlot: '@max-[52rem]/search-toolbar:basis-full',
      },
      details: {
        root: '-mt-[calc(var(--cp-toolbar-tuck,0px)-1rem)]',
      },
    },
    flush: {
      true: { sectionContent: 'pt-0' },
    },
    tabbedDetail: {
      true: {
        root: 'min-h-dvh',
        tabsToolbarSlot:
          'min-h-9.5 pointer-coarse:min-h-12 md:[&>[data-cp-toolbar=search]]:flex-nowrap md:[&>[data-cp-toolbar=search]]:pb-1',
        tabsWrapper:
          '@container/detail-tabs max-md:gap-x-1 max-md:has-[[data-cp-toolbar=actions]]:flex-nowrap max-md:has-[[data-cp-toolbar=actions]]:items-end',
      },
    },
    bottomSpace: {
      true: { body: 'pb-32' },
    },
  },
  defaultVariants: { variant: 'default' },
});

const tabStyles = tv({
  extend: focusRing,
  base: 'group relative isolate -mb-px flex min-h-0 cursor-default items-center gap-1.5 rounded-t-xl border border-b-0 border-transparent px-3.5 pt-2 pb-1.5 text-sm whitespace-nowrap text-muted transition forced-color-adjust-none select-none [-webkit-tap-highlight-color:transparent] hover:bg-emphasis/70 hover:text-secondary disabled:text-subtle selected:z-10 selected:border-default selected:bg-linear-to-b selected:from-(--sheen) selected:to-subtle selected:text-primary selected:shadow-[inset_0_1px_0_0_--theme(--box-shadow-color-edge/95%),0_-1px_3px_-1px_--theme(--box-shadow-color-default/4%),0_-3px_8px_-3px_--theme(--box-shadow-color-default/3%)] [&_svg]:fill-muted [&_svg]:transition hover:[&_svg]:fill-emphasis selected:[&_svg]:fill-muted',
  variants: {
    isDisabled: {
      true: 'text-subtle',
    },
  },
});

const toolbarContentStyles = tv({
  base: 'flex min-h-9 w-full items-end justify-end gap-1.5 pr-1 pb-1 pl-2',
  variants: {
    isPageHeader: { true: 'ml-[var(--sidebar-toggle-gap,0px)]' },
    wrap: { true: 'flex-wrap' },
    variant: {
      default: '',
      actions: 'gap-1 px-1',
      split:
        'max-md:contents max-md:[&>:first-child]:col-span-2 max-md:[&>:first-child]:row-start-1',
      search: 'min-w-0 items-start gap-2 pb-3 pl-1',
    },
  },
});

const headerContentStyles = tv({
  base: 'relative flex w-full items-center',
});

const mobileTabStyles = tv({
  base: 'relative z-10 flex w-full min-w-0 flex-row items-center gap-1.5 self-end rounded-t-xl rounded-b-none border border-b-0 border-default bg-linear-to-b from-(--sheen) to-subtle px-3.5 pt-2 pb-1.5 text-sm whitespace-nowrap text-primary shadow-[inset_0_1px_0_0_--theme(--box-shadow-color-edge/95%),0_-1px_3px_-1px_--theme(--box-shadow-color-default/4%),0_-3px_8px_-3px_--theme(--box-shadow-color-default/3%)]',
  variants: {
    interactive: {
      true: 'hover:!bg-linear-to-b hover:from-(--sheen) hover:to-subtle',
      false: 'cursor-default',
    },
  },
});

export interface ContentPanelProps extends ComponentPropsWithoutRef<'div'> {
  variant?: 'default' | 'details';
  tabs?: ContentPanelTabs;
}

export function ContentPanel({
  children,
  className,
  variant,
  tabs,
  ...props
}: PropsWithChildren<ContentPanelProps>) {
  const {
    root,
    bodyCell,
    stickyArea,
    toolbarSlot,
    cardFrame,
    headerSlot,
    tabsWrapper,
    tabList,
    tabsToolbarSlot,
  } = styles({
    variant,
    tabbedDetail: variant === 'details' && (tabs?.items.length ?? 0) > 1,
  });
  const rootRef = useRef<HTMLDivElement>(null);
  const stickyAreaRef = useRef<HTMLDivElement>(null);
  const tabsWrapperRef = useRef<HTMLDivElement>(null);
  const [slots, setSlots] = useState<
    Record<ContentPanelSlotName, HTMLElement | null | undefined>
  >({ toolbar: undefined, header: undefined });

  const getSlot = useCallback(
    (slot: ContentPanelSlotName) => slots[slot],
    [slots],
  );

  const setSlot = useCallback(
    (slot: ContentPanelSlotName, element: HTMLElement | null) => {
      setSlots((current) => {
        if (current[slot] === element) {
          return current;
        }
        return { ...current, [slot]: element };
      });
    },
    [],
  );

  const hasTabs = !!tabs && tabs.items.length > 0;

  useEffect(() => {
    const stickyAreaElement = stickyAreaRef.current;
    const rootElement = rootRef.current;
    const toolbarElement = hasTabs ? tabsWrapperRef.current : slots.toolbar;
    if (!rootElement) {
      return;
    }
    const update = () => {
      const stickyHeight = stickyAreaElement?.offsetHeight ?? 0;
      const toolbarHeight = toolbarElement?.offsetHeight ?? 0;
      rootElement.style.setProperty(
        '--cp-sticky-area-height',
        `${stickyHeight}px`,
      );
      rootElement.style.setProperty(
        '--cp-toolbar-height',
        `${toolbarHeight}px`,
      );
    };
    update();
    const observer = new ResizeObserver(update);
    if (stickyAreaElement) observer.observe(stickyAreaElement);
    if (toolbarElement) observer.observe(toolbarElement);
    return () => observer.disconnect();
  }, [slots.toolbar, hasTabs]);

  const contextValue = useMemo(
    () => ({ getSlot, setSlot }),
    [getSlot, setSlot],
  );

  return (
    <ContentPanelContext.Provider value={contextValue}>
      <div
        {...props}
        ref={rootRef}
        className={root({ className })}
        data-content-panel-fill-viewport=""
      >
        <div className={bodyCell()}>{children}</div>
        <div ref={stickyAreaRef} className={stickyArea()}>
          {hasTabs ? (
            <Tabs
              ref={tabsWrapperRef}
              panelRef={variant === 'details' ? rootRef : undefined}
              tabs={tabs.items}
              maxVisible={tabs.maxVisible}
              defaultTab={tabs.defaultId}
              queryParam={tabs.queryParam}
              stateParams={tabs.stateParams}
              selectedTab={tabs.selectedId}
              onSelect={tabs.onSelect}
              wrapperClassName={tabsWrapper()}
              tabListClassName={tabList()}
              trailing={
                <ContentPanelSlotElement
                  slot="toolbar"
                  className={tabsToolbarSlot()}
                />
              }
            />
          ) : (
            <ContentPanelSlotElement slot="toolbar" className={toolbarSlot()} />
          )}
          <div className={cardFrame()}>
            <ContentPanelCornerMasks />
            <ContentPanelSlotElement slot="header" className={headerSlot()} />
          </div>
        </div>
      </div>
    </ContentPanelContext.Provider>
  );
}

interface TabsProps {
  panelRef?: React.RefObject<HTMLDivElement | null>;
  ref?: React.Ref<HTMLDivElement>;
  tabs: ContentPanelTab[];
  maxVisible?: number;
  defaultTab?: string;
  queryParam?: string;
  stateParams?: (key: string) => boolean;
  selectedTab?: string;
  onSelect?: (id: string) => void;
  wrapperClassName: string;
  tabListClassName: string;
  trailing?: ReactNode;
}

function Tabs({
  ref,
  panelRef,
  tabs,
  maxVisible,
  defaultTab,
  queryParam,
  stateParams,
  selectedTab: controlledSelectedTab,
  onSelect,
  wrapperClassName,
  tabListClassName,
  trailing,
}: TabsProps) {
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const disabledTabs = tabs.filter((tab) => tab.disabled).map((tab) => tab.id);
  const requestedTab = queryParam ? searchParams.get(queryParam) : null;
  const fallbackTab =
    tabs.find((tab) => tab.id === defaultTab && !tab.disabled && !tab.href)
      ?.id ?? tabs.find((tab) => !tab.disabled && !tab.href)?.id;
  const selectableTab = tabs.some(
    (tab) => tab.id === requestedTab && !tab.disabled && !tab.href,
  );
  const isControlled = controlledSelectedTab !== undefined;
  const selectedTab = isControlled
    ? controlledSelectedTab
    : requestedTab && selectableTab
      ? requestedTab
      : fallbackTab;

  const previousTab = useRef(selectedTab);
  useLayoutEffect(() => {
    const previous = previousTab.current;
    previousTab.current = selectedTab;
    if (
      !panelRef?.current ||
      previous === selectedTab ||
      !queryParam ||
      isControlled
    )
      return;
    const top = panelRef.current.getBoundingClientRect().top;
    if (top < 0) window.scrollBy({ top, behavior: 'instant' });
  }, [selectedTab, panelRef, queryParam, isControlled]);

  const isStateful = Boolean(stateParams && queryParam && !isControlled);
  const searchString = searchParams.toString();
  useEffect(() => {
    if (!stateParams || !queryParam || isControlled || !selectedTab) return;
    writeTabState(
      tabStateStorageKey(location.pathname, queryParam, selectedTab),
      pickParams(new URLSearchParams(searchString), stateParams),
    );
  }, [
    stateParams,
    queryParam,
    isControlled,
    selectedTab,
    location.pathname,
    searchString,
  ]);

  const paramsForTab = useCallback(
    (current: URLSearchParams, tabId: string) => {
      const params = new URLSearchParams(current);
      if (!queryParam) return params;
      if (isStateful && stateParams && tabId !== selectedTab) {
        Array.from(params.keys())
          .filter(stateParams)
          .forEach((key) => params.delete(key));
        readTabState(
          tabStateStorageKey(location.pathname, queryParam, tabId),
        ).forEach((value, key) => {
          if (stateParams(key)) params.append(key, value);
        });
      }
      if (tabId === fallbackTab) {
        params.delete(queryParam);
      } else {
        params.set(queryParam, tabId);
      }
      return params;
    },
    [
      queryParam,
      isStateful,
      stateParams,
      selectedTab,
      location.pathname,
      fallbackTab,
    ],
  );

  const hrefFor = useCallback(
    (tabId: string): string | undefined => {
      if (isControlled || !queryParam) return undefined;
      const params = paramsForTab(searchParams, tabId);
      const queryString = params.toString();
      return (
        location.pathname +
        (queryString ? `?${queryString}` : '') +
        location.hash
      );
    },
    [
      isControlled,
      queryParam,
      searchParams,
      paramsForTab,
      location.pathname,
      location.hash,
    ],
  );

  const routerOptionsFor = (tab: ContentPanelTab) =>
    tab.href
      ? tab.routerOptions
      : { preventScrollReset: true, ...tab.routerOptions };

  const selectTab = useCallback(
    (next: string) => {
      if (tabs.some((tab) => tab.id === next && tab.href)) return;
      if (next === selectedTab) return;
      if (isControlled) {
        onSelect?.(next);
      } else if (queryParam) {
        setSearchParams((old) => paramsForTab(old, next), {
          preventScrollReset: true,
        });
        onSelect?.(next);
      } else {
        onSelect?.(next);
      }
    },
    [
      selectedTab,
      isControlled,
      onSelect,
      queryParam,
      paramsForTab,
      setSearchParams,
      tabs,
    ],
  );

  // Split `tabs` into visible (rendered as actual tabs) and overflow (folded
  // into a "More" dropdown next to the tablist) at desktop sizes. When the
  // selected tab is past the cap we promote it into the visible set so it's
  // always reachable without opening the dropdown.
  const { visibleTabs, overflowTabs } = useMemo(
    () => splitTabsForOverflow(tabs, maxVisible, selectedTab),
    [tabs, maxVisible, selectedTab],
  );

  // Horizontal scroll for cases where the visible tabs (capped at maxVisible
  // but still arbitrarily wide via long labels) overflow the available
  // tablist width. The More dropdown handles count overflow; this handles
  // width overflow. See scroll-wrapper class comment below.
  const [scrollElement, setScrollElement] = useState<HTMLDivElement | null>(
    null,
  );
  const scrollEdges = useScrollEdges(scrollElement, visibleTabs);
  const revealedTabRef = useRef<string>(undefined);
  const followSelectedTabRef = useRef(true);
  const visibleTabIds = JSON.stringify(visibleTabs.map(({ id }) => id));

  const scrollByDelta = (delta: number) => {
    followSelectedTabRef.current = false;
    scrollElement?.scrollBy({ left: delta, behavior: 'smooth' });
  };

  // Auto-scroll the selected tab into view when the selection changes from
  // outside (e.g. a filter activates an off-screen tab). Operates directly on
  // the scroll container's scrollLeft — scrollIntoView would propagate to
  // ancestor scroll containers and move the page.
  //
  // CHEVRON_AREA reserves space at each edge so the active tab doesn't end up
  // tucked under the chevron's fade gradient overlay. We trigger a scroll even
  // when the tab is technically visible but inside that area.
  useEffect(() => {
    const wrap = scrollElement;
    if (!wrap || !selectedTab) return;
    const behavior =
      (revealedTabRef.current ?? selectedTab) === selectedTab
        ? 'auto'
        : 'smooth';
    followSelectedTabRef.current = true;
    const stopFollowing = () => {
      followSelectedTabRef.current = false;
    };
    const observer = new ResizeObserver(() => {
      wrap
        .querySelectorAll('[role="tab"]')
        .forEach((tab) => observer.observe(tab));
      if (!followSelectedTabRef.current) return;
      const tabEl = wrap.querySelector<HTMLElement>(
        `[role="tab"][data-key="${CSS.escape(selectedTab)}"]`,
      );
      if (!tabEl) return;
      const wrapRect = wrap.getBoundingClientRect();
      const tabRect = tabEl.getBoundingClientRect();
      const CHEVRON_AREA = 48;
      const inset = Math.min(
        CHEVRON_AREA,
        Math.max(0, (wrapRect.width - tabRect.width) / 2),
      );
      const delta = Math.min(
        Math.max(tabRect.right - wrapRect.right + inset, 0),
        tabRect.left - wrapRect.left - inset,
      );
      if (delta !== 0) {
        wrap.scrollBy({ left: delta, behavior });
      }
      revealedTabRef.current = selectedTab;
    });
    observer.observe(wrap);
    wrap.addEventListener('wheel', stopFollowing, { passive: true });
    wrap.addEventListener('touchstart', stopFollowing, { passive: true });
    return () => {
      observer.disconnect();
      wrap.removeEventListener('wheel', stopFollowing);
      wrap.removeEventListener('touchstart', stopFollowing);
    };
  }, [selectedTab, visibleTabIds, scrollElement]);

  return (
    <div ref={ref} className={wrapperClassName}>
      <MobileTabsDropdown
        items={tabs}
        selectedItem={tabs.find((t) => t.id === selectedTab) ?? tabs[0]}
        onSelect={selectTab}
      />
      <AriaTabs
        // `min-w-0` lets the flex item shrink below its content width when
        // siblings need space — that's what enables the internal horizontal
        // scroll. Intentionally no `flex-1`: when tabs fit naturally we want
        // AriaTabs to size to its content so the More button sits right next
        // to the last tab (no dead space).
        className="relative hidden min-w-0 self-stretch md:flex"
        selectedKey={selectedTab}
        disabledKeys={disabledTabs}
        onSelectionChange={(tab) => selectTab(String(tab))}
      >
        {/* Scroll wrapper is a normal flex child so AriaTabs can size to its
            content (no dead space before the More button when tabs fit).
            `-mb-px` extends it 1px past AriaTabs' content edge and `pb-px`
            absorbs the tabs' own `-mb-px` so they still extend into the
            cardFrame border for the merge effect. Don't put overflow-x
            directly on the tablist — it clips the -mb-px and exposes
            cardFrame's top border under the selected tab. */}
        <div
          ref={setScrollElement}
          className="-mb-px min-w-0 flex-1 [scrollbar-width:none] overflow-x-auto pb-px [&::-webkit-scrollbar]:hidden"
        >
          <AriaTabList className={tabListClassName} aria-label="Tabs">
            {visibleTabs.map((tab) => (
              <AriaTab
                key={tab.id}
                id={tab.id}
                href={tab.href ?? hrefFor(tab.id)}
                routerOptions={routerOptionsFor(tab)}
                isDisabled={tab.disabled}
                className={composeRenderProps('', (className, renderProps) =>
                  tabStyles({ ...renderProps, className }),
                )}
              >
                {tab.label}
              </AriaTab>
            ))}
          </AriaTabList>
        </div>
        {scrollEdges.start && (
          <button
            type="button"
            onClick={() => scrollByDelta(-220)}
            aria-label="Scroll tabs left"
            className="group absolute bottom-0 left-0 z-20 flex h-9 w-12 items-end justify-start bg-linear-to-r from-canvas from-40% to-transparent pb-0.5 pl-1 text-muted"
          >
            <span className="flex h-6 w-6 items-center justify-center rounded-full transition group-hover:bg-emphasis/70 group-hover:text-primary group-active:scale-90 group-active:bg-strong/70 group-active:text-primary">
              <Icon name={IconName.ChevronLeft} size="sm" />
            </span>
          </button>
        )}
        {scrollEdges.end && (
          <button
            type="button"
            onClick={() => scrollByDelta(220)}
            aria-label="Scroll tabs right"
            className="group absolute right-0 bottom-0 z-20 flex h-9 w-12 items-end justify-end bg-linear-to-l from-canvas from-40% to-transparent pr-1 pb-0.5 text-muted"
          >
            <span className="flex h-6 w-6 items-center justify-center rounded-full transition group-hover:bg-emphasis/70 group-hover:text-primary group-active:scale-90 group-active:bg-strong/70 group-active:text-primary">
              <Icon name={IconName.ChevronRight} size="sm" />
            </span>
          </button>
        )}
      </AriaTabs>
      {overflowTabs.length > 0 && (
        // Sibling of AriaTabs (not a child) so its react-aria Collection
        // doesn't conflict with the Tabs collection — MenuItem lookups
        // would otherwise resolve against the wrong collection and crash
        // with `Cannot read properties of null (reading 'isDisabled')`.
        <Dropdown>
          <DropdownTrigger>
            <Button
              variant="icon"
              className="hidden items-center gap-1.5 self-end rounded-t-xl rounded-b-none border border-b-0 border-transparent px-3 py-1.5 text-sm text-muted shadow-none hover:bg-emphasis/40 hover:text-secondary md:flex"
            >
              More
              <Icon
                name={IconName.ChevronsUpDown}
                size="sm"
                className="aspect-square opacity-60"
              />
            </Button>
          </DropdownTrigger>
          <DropdownPopover className="lg:max-w-[80vw]">
            <DropdownMenu onSelect={(key) => selectTab(String(key))}>
              {overflowTabs.map((tab) => {
                const href = tab.href ?? hrefFor(tab.id);
                return href ? (
                  <DropdownItem
                    key={tab.id}
                    href={href}
                    routerOptions={routerOptionsFor(tab)}
                    isDisabled={tab.disabled}
                  >
                    {tab.menuLabel ?? tab.label}
                  </DropdownItem>
                ) : (
                  <DropdownItem
                    key={tab.id}
                    value={tab.id}
                    isDisabled={tab.disabled}
                  >
                    {tab.menuLabel ?? tab.label}
                  </DropdownItem>
                );
              })}
            </DropdownMenu>
          </DropdownPopover>
        </Dropdown>
      )}
      {trailing}
    </div>
  );
}

function splitTabsForOverflow(
  tabs: ContentPanelTab[],
  maxVisible: number | undefined,
  selectedTab: string | undefined,
): { visibleTabs: ContentPanelTab[]; overflowTabs: ContentPanelTab[] } {
  if (maxVisible === undefined || tabs.length <= maxVisible) {
    return { visibleTabs: tabs, overflowTabs: [] };
  }
  const top = tabs.slice(0, maxVisible);
  const rest = tabs.slice(maxVisible);
  if (!selectedTab || top.some((t) => t.id === selectedTab)) {
    return { visibleTabs: top, overflowTabs: rest };
  }
  const promoted = rest.find((t) => t.id === selectedTab);
  if (!promoted) {
    return { visibleTabs: top, overflowTabs: rest };
  }
  return {
    visibleTabs: [...top, promoted],
    overflowTabs: rest.filter((t) => t.id !== selectedTab),
  };
}

function MobileTabsDropdown({
  items,
  selectedItem,
  onSelect,
}: {
  items: ContentPanelTab[];
  selectedItem?: ContentPanelTab;
  onSelect: (id: string) => void;
}) {
  if (items.length === 0) {
    return null;
  }
  const current = selectedItem ?? items[0];
  const label = (
    <span className="flex min-w-0 flex-1 flex-row items-center gap-1.5 truncate text-left [&_svg]:shrink-0">
      {current?.label}
    </span>
  );
  return (
    <div className="relative -mb-px flex max-w-full min-w-0 flex-initial md:hidden">
      {items.length === 1 ? (
        <div className={mobileTabStyles({ interactive: false })}>{label}</div>
      ) : (
        <Dropdown>
          <DropdownTrigger>
            <Button
              variant="icon"
              className={mobileTabStyles({ interactive: true })}
            >
              {label}
              <Icon
                name={IconName.ChevronsUpDown}
                size="sm"
                className="aspect-square opacity-60"
              />
            </Button>
          </DropdownTrigger>
          <DropdownPopover>
            <DropdownMenu onSelect={(key) => onSelect(String(key))}>
              {items.map((item) =>
                item.href ? (
                  <DropdownItem
                    key={item.id}
                    href={item.href}
                    routerOptions={item.routerOptions}
                    isDisabled={item.disabled}
                  >
                    {item.menuLabel ?? item.label}
                  </DropdownItem>
                ) : (
                  <DropdownItem
                    key={item.id}
                    value={item.id}
                    isDisabled={item.disabled}
                  >
                    {item.menuLabel ?? item.label}
                  </DropdownItem>
                ),
              )}
            </DropdownMenu>
          </DropdownPopover>
        </Dropdown>
      )}
    </div>
  );
}

// Fills the carved-out triangles at cardFrame's top corners with toolbar bg
// (gray-100) so it visually meets the rounded-t-2xl curve cleanly. Without
// these, the body's gray-50 leaks through the corners and shows as a sliver.
//
// Sizing rules — get any of these wrong and you'll see a 1px artifact:
// 1. SVG width/height/viewBox === cardFrame's border-radius value (currently
//    `rounded-t-2xl` = 16px, so 16×16). The arc must use the SAME radius
//    centered at the SVG's bottom-right (e.g. `M16 0 A16 16 0 0 0 0 16`)
//    so it traces cardFrame's actual outer curve exactly.
// 2. The wrapper is positioned with `-top-px -left-px -right-px` to offset
//    cardFrame's 1px border — without this, the wrapper sits inside the
//    border (at the padding edge) and the masks miss the outer 1px sliver.
// 3. Wrapper is `absolute` and cardFrame is `relative`. cardFrame intentionally
//    does NOT have `overflow-clip` so this wrapper extends past the border.
//
// If you change `rounded-t-2xl` or the border width, update the SVG dimensions
// and the wrapper offsets to match. Verify visually at scale (zoomed in) — the
// arc easily looks correct at normal zoom but covers the border by 1px.
function ContentPanelCornerMasks() {
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute -top-px -right-px -left-px flex h-4"
    >
      <svg
        width="16"
        height="16"
        viewBox="0 0 16 16"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="shrink-0 fill-canvas"
      >
        <path d="M16 0A16 16 0 0 0 0 16V0H16Z" />
      </svg>
      <svg
        width="16"
        height="16"
        viewBox="0 0 16 16"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="ml-auto shrink-0 -scale-x-100 fill-canvas"
      >
        <path d="M16 0A16 16 0 0 0 0 16V0H16Z" />
      </svg>
    </div>
  );
}

function ContentPanelSlotElement({
  slot,
  className,
}: {
  slot: ContentPanelSlotName;
  className: string;
}) {
  const ctx = use(ContentPanelContext);
  const setContextSlot = ctx?.setSlot;
  const setSlotElement = useCallback(
    (element: HTMLDivElement | null) => {
      setContextSlot?.(slot, element);
    },
    [setContextSlot, slot],
  );
  return <div ref={setSlotElement} data-cp-slot={slot} className={className} />;
}

export type ContentPanelToolbarVariant =
  | 'default'
  | 'search'
  | 'split'
  | 'actions';

export interface ContentPanelToolbarProps extends ComponentPropsWithoutRef<'div'> {
  variant?: ContentPanelToolbarVariant;
  isPageHeader?: boolean;
  wrap?: boolean;
}

export function ContentPanelToolbar({
  children,
  className,
  variant,
  wrap,
  isPageHeader,
  ...props
}: PropsWithChildren<ContentPanelToolbarProps>) {
  const ctx = use(ContentPanelContext);
  const element = ctx?.getSlot('toolbar');

  const content = (
    <div
      {...props}
      data-cp-toolbar={variant}
      data-page-toolbar={isPageHeader || undefined}
      className={toolbarContentStyles({
        variant,
        wrap,
        isPageHeader,
        className,
      })}
    >
      {children}
    </div>
  );

  if (!ctx) {
    return content;
  }
  if (!element) {
    return null;
  }
  return createPortal(content, element);
}

export function ContentPanelHeader({
  children,
  className,
  ...props
}: PropsWithChildren<ComponentPropsWithoutRef<'div'>>) {
  const ctx = use(ContentPanelContext);
  const element = ctx?.getSlot('header');

  const content = (
    <div {...props} className={headerContentStyles({ className })}>
      {children}
    </div>
  );

  if (!ctx) {
    return content;
  }
  if (!element) {
    return null;
  }
  return createPortal(content, element);
}

export interface ContentPanelBodyProps extends ComponentPropsWithoutRef<'div'> {
  bottomSpace?: boolean;
}

export function ContentPanelBody({
  children,
  className,
  bottomSpace,
  ...props
}: PropsWithChildren<ContentPanelBodyProps>) {
  const { body } = styles({ bottomSpace });
  return (
    <div {...props} className={body({ className })}>
      {children}
    </div>
  );
}

interface ContentPanelSectionProps extends ComponentPropsWithoutRef<'div'> {
  fadeClassName?: string;
  flush?: boolean;
}

export function ContentPanelSection({
  children,
  className,
  fadeClassName,
  flush,
  ...props
}: PropsWithChildren<ContentPanelSectionProps>) {
  const { sectionRoot, sectionFade, sectionContent } = styles({ flush });
  return (
    <div {...props} className={sectionRoot({ className })}>
      <div aria-hidden className={sectionFade({ className: fadeClassName })} />
      <div className={sectionContent()}>{children}</div>
    </div>
  );
}
