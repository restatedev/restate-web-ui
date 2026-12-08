import {
  SidebarNavItem,
  type SidebarLocation,
  type SidebarMatch,
  type SidebarSubItem,
} from '@restate/ui-layout';
import { Icon, IconName } from '@restate/ui-icons';
import { TruncateMiddle } from '@restate/ui-tooltip';
import { useLocation } from 'react-router';
import { useEffect } from 'react';
import { useRestateContext } from '@restate/features-restate-context';
import { useInvocationsRecent } from './useInvocationsMemory';
import { TERMINAL_INVOCATION_STATUSES } from '@restate/data-access-admin-api-spec';
import { useInvocationTransitionSort } from '@restate/data-access-admin-api-hooks';
import {
  isTransitionSortDefault,
  isTransitionSortIndexed,
  type InvocationTransitionSort,
} from '@restate/data-access-query';
import { describeStatusFilter } from './describeStatusFilter';
import { StatusDot } from '@restate/ui-loading';
import { tv } from '@restate/util-styles';
import { useSavedInvocationViews } from './useSavedInvocationViews';
import { HELD_UP_STATUSES, useHeldUpCount } from './useHeldUpCount';
import {
  findSavedInvocationView,
  getSavedViewState,
  savedViewHref,
  type SavedInvocationView,
} from './savedInvocationViews';

// ─────────────────────────────────────────────────────────────
// Preset definitions
// ─────────────────────────────────────────────────────────────

interface InvocationShortcut {
  id: string;
  label: string;
  hint?: string;
  filters: {
    id: string;
    operation: string;
    value?: unknown;
  }[];
  sort?: { field: string; order: 'ASC' | 'DESC' };
  columns?: string[];
}

// Mirror of setDefaultColumns in invocations-route/columns.tsx. Kept in
// lockstep manually since this file can't depend on the feature lib.
const DEFAULT_PRESET_COLUMNS = [
  'id',
  'created_at',
  'duration',
  'target',
  'status',
];

// Operations that are meaningful on their own (no value required).
const VALUELESS_OPERATIONS = new Set(['IS NULL', 'IS NOT NULL']);

const INVOCATION_SHORTCUTS: InvocationShortcut[] = [
  {
    id: 'processing',
    label: 'Running',
    sort: { field: 'created_at', order: 'DESC' },
    filters: [
      {
        id: 'status',
        operation: 'IN',
        value: ['running'],
      },
    ],
  },
  {
    id: 'inflight',
    label: 'In-flight',
    hint: 'Not finished yet: running, held up or suspended',
    sort: { field: 'created_at', order: 'DESC' },
    filters: [
      {
        id: 'status',
        operation: 'NOT_IN',
        value: ['succeeded', 'failed', 'cancelled', 'killed', 'scheduled'],
      },
    ],
  },
  {
    id: 'stuck',
    label: 'Held up',
    hint: 'Waiting to start, retry or resume',
    filters: [
      {
        id: 'status',
        operation: 'IN',
        value: [...HELD_UP_STATUSES],
      },
    ],
    sort: { field: 'transitioned_at', order: 'ASC' },
  },
  {
    id: 'completed',
    label: 'Completed',
    sort: { field: 'transitioned_at', order: 'DESC' },
    filters: [
      {
        id: 'status',
        operation: 'IN',
        value: TERMINAL_INVOCATION_STATUSES,
      },
    ],
  },
  {
    id: 'suspended',
    label: 'Suspended',
    hint: 'Waiting for a call, timer, promise or awakeable',
    sort: { field: 'created_at', order: 'DESC' },
    filters: [{ id: 'status', operation: 'IN', value: ['suspended'] }],
  },
  // {
  //   id: 'idempotent',
  //   label: 'Idempotent',
  //   filters: [{ id: 'idempotency_key', operation: 'IS NOT NULL' }],
  //   columns: [...DEFAULT_PRESET_COLUMNS, 'idempotency_key'],
  // },
  // {
  //   id: 'retried',
  //   label: 'Most retried',
  //   filters: [{ id: 'retry_count', operation: 'GREATER_THAN', value: 1 }],
  //   sort: { field: 'retry_count', order: 'DESC' },
  //   columns: [...DEFAULT_PRESET_COLUMNS, 'retry_count'],
  // },
  {
    id: 'scheduled',
    label: 'Scheduled',
    hint: 'Set to start later',
    filters: [{ id: 'status', operation: 'IN', value: ['scheduled'] }],
    sort: { field: 'created_at', order: 'DESC' },
    columns: [...DEFAULT_PRESET_COLUMNS, 'scheduled_start_at'],
  },
  {
    id: 'notcompleted',
    label: 'Not completed',
    hint: 'Not finished yet, including scheduled',
    sort: { field: 'created_at', order: 'DESC' },
    filters: [
      {
        id: 'status',
        operation: 'NOT_IN',
        // Mirror of COMPLETED_STATUSES in @restate/util-invocation-links;
        // matches toInFlightPlusScheduledInvocationsHref (in-flight + scheduled).
        value: TERMINAL_INVOCATION_STATUSES,
      },
    ],
  },
];

const ALL_INVOCATIONS_SHORTCUT: InvocationShortcut = {
  id: 'all',
  label: 'All',
  filters: [],
  sort: { field: 'created_at', order: 'DESC' },
  // Carry the default columns so the All link is never a truly-empty URL — the
  // route loader treats only an empty /invocations as a fresh entry to apply
  // the configured default preset to, so this keeps "All" meaning "All".
  columns: DEFAULT_PRESET_COLUMNS,
};

function shortcutSort(
  s: InvocationShortcut,
  transitionSort: InvocationTransitionSort,
): InvocationShortcut['sort'] {
  if (s.sort?.field === 'transitioned_at') {
    return isTransitionSortIndexed(
      transitionSort,
      s.filters.map(({ id }) => id),
    )
      ? s.sort
      : { field: 'created_at', order: s.sort.order };
  }
  return s.sort?.field === 'created_at' &&
    isTransitionSortDefault(transitionSort)
    ? { field: 'transitioned_at', order: 'DESC' }
    : s.sort;
}

function shortcutSearch(
  s: InvocationShortcut,
  transitionSort: InvocationTransitionSort,
): string {
  const params = new URLSearchParams();
  const sort = shortcutSort(s, transitionSort);
  for (const f of s.filters) {
    params.set(
      `filter_${f.id}`,
      JSON.stringify(
        f.value !== undefined
          ? { operation: f.operation, value: f.value }
          : { operation: f.operation },
      ),
    );
  }
  if (sort) {
    params.set('sort_field', sort.field);
    params.set('sort_order', sort.order);
  }
  if (s.columns) {
    for (const col of s.columns) {
      params.append('column', col);
    }
  }
  return params.toString();
}

function shortcutHref(
  path: string,
  s: InvocationShortcut,
  transitionSort: InvocationTransitionSort,
): string {
  return `${path}?${shortcutSearch(s, transitionSort)}`;
}

const FALLBACK_INVOCATIONS_PRESET = 'processing';
let configuredDefaultInvocationsPreset: string | undefined =
  FALLBACK_INVOCATIONS_PRESET;

/**
 * Search string (filters + sort + columns) for a preset id, for callers that
 * navigate/redirect to a preset without a path (e.g. the /invocations route
 * loader). Empty for unknown ids.
 */
export function getInvocationPresetSearch(
  id: string,
  transitionSort: InvocationTransitionSort,
): string {
  const shortcut =
    id === ALL_INVOCATIONS_SHORTCUT.id
      ? ALL_INVOCATIONS_SHORTCUT
      : INVOCATION_SHORTCUTS.find((s) => s.id === id);
  return shortcut ? shortcutSearch(shortcut, transitionSort) : '';
}

export interface InvocationPresetDefinition {
  id: string;
  label: string;
  hint?: string;
  filters: InvocationShortcut['filters'];
  search: string;
}

export function listInvocationPresets(
  transitionSort?: InvocationTransitionSort,
): InvocationPresetDefinition[] {
  return [
    ...INVOCATION_SHORTCUTS.slice(0, 3),
    ALL_INVOCATIONS_SHORTCUT,
    ...INVOCATION_SHORTCUTS.slice(3),
  ].map((shortcut) => ({
    id: shortcut.id,
    label: shortcut.label,
    hint: shortcut.hint,
    filters: shortcut.filters,
    search: shortcutSearch(shortcut, transitionSort),
  }));
}

// Module-level mirror of RestateContext's `defaultInvocationsPreset`, so the
// /invocations route loader (a plain module function that can't read React
// context) can apply it. Synced by InvocationsSidebarItem on render. On a cold
// load it isn't set until the sidebar mounts (after loaders run), so initialize
// it to the same Processing fallback used by the nav link.
export function setDefaultInvocationsPreset(preset: string | undefined) {
  configuredDefaultInvocationsPreset = preset ?? FALLBACK_INVOCATIONS_PRESET;
}
export function getDefaultInvocationsPreset(): string | undefined {
  return configuredDefaultInvocationsPreset;
}

const transitionSortByBaseUrl = new Map<string, InvocationTransitionSort>();

export function getInvocationsTransitionSort(
  baseUrl: string,
): { transitionSort: InvocationTransitionSort } | undefined {
  return transitionSortByBaseUrl.has(baseUrl)
    ? { transitionSort: transitionSortByBaseUrl.get(baseUrl) }
    : undefined;
}

// ─────────────────────────────────────────────────────────────
// URL classification
//
// Every /invocations URL falls into exactly one of these buckets. Computing
// the bucket once lets sub-item matchers, the Custom-query detection and the
// exported `matchesAnyInvocationPreset` all derive from a single source of
// truth instead of re-implementing the same parsing logic.
//
//   - 'detail': on `/invocations/{id}`. `id` is the invocation id; drives
//               the "{id}" extra sub-item.
//   - 'all':    on `/invocations` with no non-empty filters (the time-range
//               scope filter aside) — the baseline "show everything recent"
//               view. Matches the All sidebar item.
//   - 'preset': on `/invocations` and the URL's filter set matches one of
//               the named shortcuts (In-flight, Held up, Scheduled, …).
//               `id` is the shortcut id, used to highlight that sub-item.
//   - 'custom': on `/invocations` but the URL doesn't match 'all' or any
//               preset — the user built their own filter combination. This
//               drives the "Last query" extra sub-item.
//   - null:     not in the invocations section at all.
// ─────────────────────────────────────────────────────────────

type InvocationsUrlKind =
  | { kind: 'detail'; id: string }
  | { kind: 'all' }
  | { kind: 'preset'; id: string }
  | { kind: 'custom' }
  | { kind: 'view'; id: string }
  | null;

function isFilterParamEmpty(value: string | null): boolean {
  if (!value) return true;
  try {
    const parsed = JSON.parse(value) as { operation?: string; value?: unknown };
    if (parsed.operation && VALUELESS_OPERATIONS.has(parsed.operation)) {
      return false;
    }
    if (parsed.value === undefined) return true;
    if (Array.isArray(parsed.value) && parsed.value.length === 0) return true;
    return false;
  } catch {
    return false;
  }
}

// Time-range scoping filter that callers layer on top of any preset — e.g. the
// overview hero gauge forwards the selected range as filter_created_at (the one
// filter buildParams in @restate/util-invocation-links preserves). It's
// orthogonal to which preset a URL represents, so preset matching ignores it,
// the same way sort/column params are ignored.
const SCOPING_FILTER_KEYS = new Set(['filter_created_at']);

function sortedValue(value: unknown) {
  return Array.isArray(value) ? [...value].sort() : value;
}

function urlMatchesShortcut(
  searchParams: URLSearchParams,
  s: InvocationShortcut,
): boolean {
  // A filter with an empty-array value is a no-op marker on both sides —
  // it doesn't count toward the required set or the URL's effective filters.
  const required = s.filters.filter(
    (f) => !(Array.isArray(f.value) && f.value.length === 0),
  );
  const urlNonEmpty = Array.from(searchParams.entries()).filter(
    ([k, v]) =>
      k.startsWith('filter_') &&
      !SCOPING_FILTER_KEYS.has(k) &&
      !isFilterParamEmpty(v),
  );
  if (urlNonEmpty.length !== required.length) return false;
  return required.every((f) => {
    const raw = searchParams.get(`filter_${f.id}`);
    if (!raw) return false;
    try {
      const parsed = JSON.parse(raw) as {
        operation?: string;
        value?: unknown;
      };
      if (parsed.operation !== f.operation) return false;
      if (f.value === undefined) return true;
      // JSON.stringify works as a deep-equality check for the flat shapes
      // we store (primitives + flat arrays). Don't extend without thinking.
      return (
        JSON.stringify(sortedValue(parsed.value)) ===
        JSON.stringify(sortedValue(f.value))
      );
    } catch {
      return false;
    }
  });
}

function statusOnlyParams(searchParams: URLSearchParams) {
  const params = new URLSearchParams();
  const status = searchParams.get('filter_status');
  if (status) params.set('filter_status', status);
  return params;
}

function classifyInvocationsUrl(
  path: string,
  pathname: string,
  searchParams: URLSearchParams,
  views: SavedInvocationView[] = [],
): InvocationsUrlKind {
  if (pathname === path) {
    const view = findSavedInvocationView(views, searchParams);
    if (view) return { kind: 'view', id: view.id };
  }
  const detail = pathname.match(new RegExp(`^${path}/([^/]+)`));
  if (detail?.[1]) return { kind: 'detail', id: detail[1] };
  if (pathname !== path) return null;
  const preset = getInvocationStatusPreset(searchParams);
  if (preset === 'all') return { kind: 'all' };
  if (preset === 'custom') return { kind: 'custom' };
  return { kind: 'preset', id: preset };
}

/**
 * True when the URL is the All view or matches a named preset. The
 * /invocations route uses this to decide whether to remember the URL as
 * a "Last query" entry in the sidebar.
 */
export function matchesAnyInvocationPreset(
  searchParams: URLSearchParams,
): boolean {
  if (urlMatchesShortcut(searchParams, ALL_INVOCATIONS_SHORTCUT)) return true;
  return INVOCATION_SHORTCUTS.some((s) => urlMatchesShortcut(searchParams, s));
}

// Keep in sync with ALL_INVOCATIONS_SHORTCUT + INVOCATION_SHORTCUTS ids.
export type InvocationPreset =
  | 'all'
  | 'inflight'
  | 'stuck'
  | 'processing'
  | 'idempotent'
  | 'scheduled'
  | 'completed'
  | 'suspended'
  | 'notcompleted'
  | 'custom';

export function hasScopingFilter(searchParams: URLSearchParams) {
  return Array.from(searchParams.entries()).some(
    ([key, value]) =>
      SCOPING_FILTER_KEYS.has(key) && !isFilterParamEmpty(value),
  );
}

/**
 * Classifies a query by its `filter_*` params into the preset it matches, or
 * `'custom'` for any other filter combination. Same matching semantics as
 * `matchesAnyInvocationPreset` (sort/column params ignored), but returns which
 * preset rather than just whether one matched.
 */
export function getInvocationPreset(
  searchParams: URLSearchParams,
): InvocationPreset {
  if (urlMatchesShortcut(searchParams, ALL_INVOCATIONS_SHORTCUT)) return 'all';
  const preset = INVOCATION_SHORTCUTS.find((s) =>
    urlMatchesShortcut(searchParams, s),
  );
  return (preset?.id as InvocationPreset) ?? 'custom';
}

export function getInvocationStatusPreset(
  searchParams: URLSearchParams,
): InvocationPreset {
  return getInvocationPreset(statusOnlyParams(searchParams));
}

// ─────────────────────────────────────────────────────────────
// Component
// ─────────────────────────────────────────────────────────────

const MAX_VISIBLE_SAVED_VIEWS = 5;

const labelStyles = tv({
  slots: {
    root: 'flex min-w-0 flex-auto items-center gap-2',
    name: 'min-w-0 flex-auto truncate',
    count:
      'min-w-5 shrink-0 rounded border border-warning-strong/20 bg-warning-subtle px-1 text-right text-2xs leading-4 font-medium text-warning-strong tabular-nums',
  },
});

function PresetLabel({ label, count }: { label: string; count: number }) {
  const s = labelStyles();
  return (
    <span className={s.root()}>
      <span className={s.name()}>{label}</span>
      <span className={s.count()} aria-label={`${count} held up`}>
        {count}
      </span>
    </span>
  );
}

function SavedViewLabel({
  name,
  isEdited,
}: {
  name: string;
  isEdited: boolean;
}) {
  const s = labelStyles();
  return (
    <span className={s.root()}>
      <Icon name={IconName.Bookmark} size="sm" tone="subtle" aria-hidden />
      <span className={s.name()}>{name}</span>
      {isEdited && <StatusDot intent="warning" size="xs" />}
    </span>
  );
}

interface InvocationsSidebarItemProps {
  baseUrl?: string;
  disabled?: boolean;
  preserveSearchParams?: boolean | string[];
}

export function InvocationsSidebarItem({
  baseUrl = '',
  disabled,
  preserveSearchParams = false,
}: InvocationsSidebarItemProps) {
  const path = `${baseUrl}/invocations`;
  const { recent } = useInvocationsRecent();
  const { defaultInvocationsPreset } = useRestateContext();
  const transitionSort = useInvocationTransitionSort();
  const location = useLocation();
  const shortcuts = INVOCATION_SHORTCUTS;
  const { views } = useSavedInvocationViews();
  const heldUpCount = useHeldUpCount();

  const resolvedDefaultInvocationsPreset =
    defaultInvocationsPreset ?? FALLBACK_INVOCATIONS_PRESET;

  // Mirror the configured default preset to the module store so the route
  // loader can apply it on the next /invocations navigation.
  useEffect(() => {
    setDefaultInvocationsPreset(resolvedDefaultInvocationsPreset);
  }, [resolvedDefaultInvocationsPreset]);

  useEffect(() => {
    transitionSortByBaseUrl.set(baseUrl, transitionSort);
  }, [baseUrl, transitionSort]);

  // The Invocations nav link lands on the configured preset.
  const defaultShortcut =
    shortcuts.find((s) => s.id === resolvedDefaultInvocationsPreset) ??
    ALL_INVOCATIONS_SHORTCUT;
  const defaultView = views.find((view) => view.isDefault);
  const current = classifyInvocationsUrl(
    path,
    location.pathname,
    new URLSearchParams(location.search),
    views,
  );

  // Sub-item match functions all derive from the same classifier — the
  // active preset (if any) wins exactly one highlight.
  const classify = (loc: SidebarLocation) =>
    classifyInvocationsUrl(path, loc.pathname, loc.searchParams, views);

  const presetSubItems: SidebarSubItem[] = shortcuts.map((s) => ({
    href: shortcutHref(path, s, transitionSort),
    label:
      s.id === 'stuck' && heldUpCount ? (
        <PresetLabel label={s.label} count={heldUpCount} />
      ) : (
        s.label
      ),
    hint: s.hint,
    match: ((loc) => {
      const k = classify(loc);
      return k?.kind === 'preset' && k.id === s.id;
    }) satisfies SidebarMatch,
    preserveSearchParams,
  }));
  const allSubItem: SidebarSubItem = {
    href: shortcutHref(path, ALL_INVOCATIONS_SHORTCUT, transitionSort),
    label: 'All',
    match: (loc) => classify(loc)?.kind === 'all',
    preserveSearchParams,
  };
  // Requested rail order: Running, In-flight, Held up, then All, then the
  // rest — so All sits after the first three presets in the sub-item list.
  const locationParams = new URLSearchParams(location.search);
  const savedSubItems: SidebarSubItem[] = views.map((view) => {
    const isEdited =
      current?.kind === 'view' &&
      current.id === view.id &&
      getSavedViewState(
        view,
        locationParams,
        (key) => key === 'scan' && !locationParams.has('scan'),
      ).isEdited;
    return {
      href: savedViewHref(path, view),
      label: <SavedViewLabel name={view.name} isEdited={isEdited} />,
      match: (loc) => {
        const k = classify(loc);
        return k?.kind === 'view' && k.id === view.id;
      },
      preserveSearchParams: false,
    };
  });
  const visibleSaved = savedSubItems.slice(0, MAX_VISIBLE_SAVED_VIEWS);
  const subItems: SidebarSubItem[] = [
    ...presetSubItems.slice(0, 3),
    allSubItem,
    ...visibleSaved,
    ...presetSubItems.slice(3),
    ...savedSubItems.slice(MAX_VISIBLE_SAVED_VIEWS),
  ];

  // The 5th slot (rendered between the fixed rail and the More dropdown)
  // shows at most one item. Current URL beats memory:
  // - on a detail page → that invocation id (active)
  // - on a custom-filter /invocations URL → "Last query" (active)
  // - on an overflow preset (Idempotent, Most retried, …) → preset label (active)
  // - otherwise fall back to the last remembered detail/custom (not active)
  // Fixed rail presets (Running, In-flight, Held up, All) don't appear here —
  // they already have their own row in the rail.
  const FIXED_PRESET_IDS = new Set(['inflight', 'stuck', 'processing']);

  const extraSubItems: SidebarSubItem[] = [];
  if (current?.kind === 'detail') {
    const id = current.id;
    extraSubItems.push({
      href: `${path}/${id}`,
      label: (
        <span className="min-w-0 flex-auto truncate font-mono">
          <TruncateMiddle text={id} />
        </span>
      ),
      match: (loc) => loc.pathname === `${path}/${id}`,
      preserveSearchParams: false,
    });
  } else if (current?.kind === 'custom') {
    const value = location.search.replace(/^\?/, '');
    extraSubItems.push({
      href: `${path}?${value}`,
      label:
        describeStatusFilter(
          new URLSearchParams(location.search).get('filter_status'),
        ) ?? 'Last query',
      match: (loc) => classify(loc)?.kind === 'custom',
      preserveSearchParams: false,
    });
  } else if (current?.kind === 'preset' && !FIXED_PRESET_IDS.has(current.id)) {
    const preset = shortcuts.find((s) => s.id === current.id);
    if (preset) {
      const presetId = preset.id;
      extraSubItems.push({
        href: shortcutHref(path, preset, transitionSort),
        label: preset.label,
        match: (loc) => {
          const k = classify(loc);
          return k?.kind === 'preset' && k.id === presetId;
        },
        preserveSearchParams,
      });
    }
  } else if (current?.kind !== 'view' && recent?.type === 'invocation') {
    const id = recent.value;
    extraSubItems.push({
      href: `${path}/${id}`,
      label: (
        <span className="min-w-0 flex-auto truncate font-mono">
          <TruncateMiddle text={id} />
        </span>
      ),
      match: (loc) => loc.pathname === `${path}/${id}`,
      preserveSearchParams: false,
    });
  } else if (current?.kind !== 'view' && recent?.type === 'custom') {
    extraSubItems.push({
      href: `${path}?${recent.value}`,
      label: 'Last query',
      match: (loc) => classify(loc)?.kind === 'custom',
      preserveSearchParams: false,
    });
  }

  return (
    <SidebarNavItem
      href={
        defaultView
          ? savedViewHref(path, defaultView)
          : shortcutHref(path, defaultShortcut, transitionSort)
      }
      icon={IconName.Invocation}
      label="Invocations"
      preserveSearchParams={preserveSearchParams}
      disabled={disabled}
      subItems={subItems}
      extraSubItems={extraSubItems}
      visibleSubCount={4 + visibleSaved.length}
    />
  );
}

export function describeStatusView(raw: string | null | undefined) {
  if (!raw) return undefined;
  const params = new URLSearchParams();
  params.set('filter_status', raw);
  const preset = getInvocationPreset(params);
  const shortcut = INVOCATION_SHORTCUTS.find(({ id }) => id === preset);
  return shortcut?.label ?? describeStatusFilter(raw);
}
