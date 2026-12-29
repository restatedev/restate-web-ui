import { useMemo } from 'react';
import { useHref, useNavigate } from 'react-router';
import { useInvocationTransitionSort } from '@restate/data-access-admin-api-hooks';
import { useRestateContext } from '@restate/features-restate-context';
import {
  showErrorNotification,
  showSuccessNotification,
} from '@restate/ui-notification';
import { copyToClipboard } from '@restate/ui-copy';
import { SavedViewsPicker } from '@restate/ui-saved-views';
import {
  describeStatusView,
  findSavedInvocationView,
  getInvocationPreset,
  hasScopingFilter,
  getSavedViewState,
  hasSavedViewFilters,
  listInvocationPresets,
  SAVED_VIEW_QUERY_PARAM,
  savedViewHref,
  SCAN_QUERY_PARAM,
  SHARED_VIEW_NAME_PARAM,
  sharedViewHref,
  suggestSavedViewName,
  toSavedViewSearch,
  useSavedInvocationViews,
  withPinnedScope,
} from '@restate/util-sidebar-nav';
import type { ScanMode } from './ScanMenu';
import { describeSavedViewValue } from './savedViewDetails';
import { useSchema } from './useSchema';

const PRESET_PREFIX = 'preset:';
const STATUS_FILTER_KEY = 'filter_status';

function withScan(params: URLSearchParams, scan: ScanMode) {
  const next = new URLSearchParams(params);
  next.set(SCAN_QUERY_PARAM, scan);
  next.delete(SAVED_VIEW_QUERY_PARAM);
  next.delete(SHARED_VIEW_NAME_PARAM);
  return next;
}

export function InvocationsSavedViews({
  searchParams,
  baseUrl,
  scan,
}: {
  searchParams: URLSearchParams;
  baseUrl: string;
  scan: ScanMode;
}) {
  const { views, create, update, remove, move, setDefault } =
    useSavedInvocationViews();
  const navigate = useNavigate();
  const transitionSort = useInvocationTransitionSort();
  const { schema } = useSchema();
  const { onAnalyticsEvent, scope } = useRestateContext();
  const path = `${baseUrl}/invocations`;
  const pathHref = useHref(path);
  const search = searchParams.toString();

  const model = useMemo(() => {
    const urlParams = new URLSearchParams(search);
    const view = findSavedInvocationView(views, urlParams);
    const params = view ? withPinnedScope(view, urlParams, scope) : urlParams;
    const state = view
      ? getSavedViewState(view, withScan(params, scan))
      : { isEdited: false, narrowStatus: undefined };
    const preset = view
      ? undefined
      : hasScopingFilter(params)
        ? 'custom'
        : getInvocationPreset(params);
    const presets = listInvocationPresets(transitionSort);
    const builtIn = presets.find(({ id }) => id === preset);
    const sharedName = view
      ? undefined
      : (params.get(SHARED_VIEW_NAME_PARAM) ?? undefined);
    return {
      params,
      view,
      presets,
      isEdited: state.isEdited,
      detail: describeStatusView(state.narrowStatus),
      label: view?.name ?? builtIn?.label ?? 'Views',
      sharedName,
      activeId:
        view?.id ?? (builtIn ? `${PRESET_PREFIX}${builtIn.id}` : undefined),
      canSaveNew:
        !view &&
        (Boolean(sharedName) ||
          (preset === 'custom' && hasSavedViewFilters(params))),
      suggestedName: sharedName ?? suggestSavedViewName(params),
    };
  }, [search, views, scan, scope, transitionSort]);

  const go = (href: string, replace = false) =>
    navigate(href, { preventScrollReset: true, replace });

  return (
    <SavedViewsPicker
      label={model.label}
      sharedName={model.sharedName}
      detail={model.detail}
      isEdited={model.isEdited}
      canSaveNew={model.canSaveNew}
      suggestedName={model.suggestedName}
      activeId={model.activeId}
      builtIn={model.presets.map(({ id, label }) => ({
        id: `${PRESET_PREFIX}${id}`,
        name: label,
      }))}
      views={views.map((view) => ({
        id: view.id,
        name: view.name,
        isDefault: view.isDefault,
        details: describeSavedViewValue(view.value, schema),
      }))}
      onOpen={(id) => {
        const preset = model.presets.find(
          (candidate) => `${PRESET_PREFIX}${candidate.id}` === id,
        );
        if (preset) {
          go(`${path}?${preset.search}`);
          return;
        }
        const view = views.find((candidate) => candidate.id === id);
        if (!view) return;
        onAnalyticsEvent?.('saved_view_opened', {
          views: views.length,
          is_default: Boolean(view.isDefault),
        });
        go(savedViewHref(path, view));
      }}
      onSaveNew={(name) => {
        const view = create(
          name,
          toSavedViewSearch(withScan(model.params, scan)),
        );
        if (!view) {
          showErrorNotification('Couldn’t save the view in this browser');
          return;
        }
        onAnalyticsEvent?.('saved_view_created', {
          views: views.length + 1,
          from_shared_link: model.params.has(SHARED_VIEW_NAME_PARAM),
        });
        go(savedViewHref(path, view), true);
        showSuccessNotification(<>Saved view “{view.name}”</>);
      }}
      onSaveChanges={() => {
        const { view } = model;
        if (!view) return;
        const value = withScan(model.params, scan);
        if (!new URLSearchParams(view.value).has(STATUS_FILTER_KEY)) {
          value.delete(STATUS_FILTER_KEY);
        }
        if (update(view.id, { value: toSavedViewSearch(value) })) {
          onAnalyticsEvent?.('saved_view_updated', { views: views.length });
          showSuccessNotification(<>Saved changes to “{view.name}”</>);
        }
      }}
      onRename={(id, name) => update(id, { name })}
      onMove={move}
      onSetDefault={(id) => {
        if (!setDefault(id)) return;
        onAnalyticsEvent?.('saved_view_default_changed', {
          views: views.length,
          is_default: id !== undefined,
        });
      }}
      defaultLabel="Open this view from Invocations in the sidebar"
      onDelete={(id) => {
        const view = views.find((candidate) => candidate.id === id);
        if (!view || !remove(id)) return;
        if (model.view?.id === id) {
          const next = new URLSearchParams(model.params);
          next.delete(SAVED_VIEW_QUERY_PARAM);
          go(`${path}?${next.toString()}`, true);
        }
        onAnalyticsEvent?.('saved_view_deleted', { views: views.length - 1 });
        showSuccessNotification(<>Deleted view “{view.name}”</>);
      }}
      onCopyLink={(id) => {
        const view = views.find((candidate) => candidate.id === id);
        if (!view) return;
        const href = sharedViewHref(
          pathHref,
          new URLSearchParams(view.value),
          view.name,
        );
        void copyToClipboard(
          new URL(href, window.location.origin).toString(),
        ).then(
          () => {
            onAnalyticsEvent?.('saved_view_link_copied', {
              views: views.length,
            });
            showSuccessNotification('Link copied');
          },
          () => showErrorNotification('Couldn’t copy the link'),
        );
      }}
    />
  );
}
