import { useState } from 'react';
import { Button } from '@restate/ui-button';
import { Icon, IconName } from '@restate/ui-icons';
import { StatusDot } from '@restate/ui-loading';
import { Popover, PopoverContent, PopoverTrigger } from '@restate/ui-popover';
import { tv } from '@restate/util-styles';
import { MAX_SAVED_VIEWS } from './savedViewsStore';
import { SaveViewDialog } from './SaveViewDialog';
import {
  EditViewsDialog,
  type SavedViewDetail,
  type SavedViewDropPosition,
} from './EditViewsDialog';

export interface SavedViewsPickerItem {
  id: string;
  name: string;
  count?: number;
  details?: SavedViewDetail[];
  isDefault?: boolean;
}

export interface SavedViewsPickerProps {
  label: string;
  detail?: string;
  isEdited?: boolean;
  canSaveNew?: boolean;
  suggestedName?: string;
  builtIn?: SavedViewsPickerItem[];
  builtInTitle?: string;
  views: SavedViewsPickerItem[];
  activeId?: string;
  onOpen: (id: string) => void;
  onSaveNew: (name: string) => void;
  onSaveChanges?: () => void;
  onRename: (id: string, name: string) => void;
  onDelete: (id: string) => void;
  onCopyLink?: (id: string) => void;
  onMove?: (
    ids: string[],
    targetId: string,
    position: SavedViewDropPosition,
  ) => void;
  onSetDefault?: (id: string | undefined) => void;
  defaultLabel?: string;
}

const styles = tv({
  slots: {
    group: 'flex shrink-0 items-center gap-1 self-end',
    trigger:
      'relative flex max-w-64 shrink-0 items-center gap-1.5 rounded-lg p-0.5 px-2 text-0.5xs',
    icon: 'aspect-square shrink-0 opacity-70',
    label: 'min-w-0 truncate font-medium',
    detail: 'shrink-0 text-muted',
    chevron: 'shrink-0 opacity-80',
    dot: 'absolute -top-0.75 -right-0.75',
    panel:
      'flex max-h-[min(36rem,70vh)] w-72 flex-col gap-2 overflow-y-auto p-1.5',
    section: 'flex flex-col',
    heading:
      'flex items-baseline justify-between px-2 pt-1 pb-1 text-xs font-semibold text-muted',
    meta: 'font-normal',
    empty: 'px-2 pb-1 text-xs text-muted',
    footer: 'flex items-center gap-1 border-t border-default pt-1.5',
  },
});

const rowStyles = tv({
  slots: {
    row: 'flex h-8 w-full min-w-0 items-center gap-2 rounded-lg px-2 text-left text-0.5xs text-primary outline-offset-[-2px] hover:bg-tint-subtle focus-visible:outline-2 focus-visible:outline-focus',
    icon: 'shrink-0 opacity-60',
    name: 'min-w-0 flex-1 truncate',
    count:
      'min-w-5 shrink-0 rounded border border-warning-strong/20 bg-warning-subtle px-1 text-right text-2xs leading-4 font-medium text-warning-strong tabular-nums',
  },
  variants: {
    isActive: { true: { row: 'bg-tint-subtle font-medium' } },
  },
});

function ViewRow({
  item,
  isActive,
  isSaved,
  isEdited,
  onOpen,
}: {
  item: SavedViewsPickerItem;
  isActive: boolean;
  isSaved: boolean;
  isEdited: boolean;
  onOpen: () => void;
}) {
  const s = rowStyles({ isActive });
  return (
    <button
      type="button"
      className={s.row()}
      onClick={onOpen}
      aria-current={isActive ? 'true' : undefined}
    >
      {isSaved && (
        <Icon name={IconName.Bookmark} size="sm" className={s.icon()} />
      )}
      <span className={s.name()}>{item.name}</span>
      {isEdited && <StatusDot intent="warning" size="xs" />}
      {Boolean(item.count) && <span className={s.count()}>{item.count}</span>}
      {isActive && <Icon name={IconName.Check} size="sm" />}
    </button>
  );
}

export function SavedViewsPicker({
  label,
  detail,
  isEdited = false,
  canSaveNew = false,
  suggestedName,
  builtIn = [],
  builtInTitle = 'Built-in',
  views,
  activeId,
  onOpen,
  onSaveNew,
  onSaveChanges,
  onRename,
  onDelete,
  onCopyLink,
  onMove,
  onSetDefault,
  defaultLabel,
}: SavedViewsPickerProps) {
  const [isOpen, setOpen] = useState(false);
  const [dialog, setDialog] = useState<'save' | 'edit' | null>(null);
  const s = styles();
  const isSaved = views.some(({ id }) => id === activeId);
  const isFull = views.length >= MAX_SAVED_VIEWS;
  const openDialog = (next: 'save' | 'edit') => {
    setOpen(false);
    setDialog(next);
  };
  const open = (id: string) => {
    setOpen(false);
    onOpen(id);
  };

  return (
    <div className={s.group()}>
      <Popover isOpen={isOpen} onOpenChange={setOpen}>
        <PopoverTrigger>
          <Button
            variant="secondary"
            className={s.trigger()}
            data-saved-views-trigger
            aria-label={isEdited ? `${label}, unsaved changes` : undefined}
          >
            <Icon
              name={isSaved ? IconName.Bookmark : IconName.ListFilter}
              size="sm"
              className={s.icon()}
            />
            <span className={s.label()}>{label}</span>
            {detail && <span className={s.detail()}>› {detail}</span>}
            <Icon
              name={IconName.ChevronsUpDown}
              size="xs"
              className={s.chevron()}
            />
            {isEdited && (
              <StatusDot intent="warning" size="xs" className={s.dot()} />
            )}
          </Button>
        </PopoverTrigger>
        <PopoverContent placement="bottom start">
          <div className={s.panel()}>
            <div className={s.section()}>
              <div className={s.heading()}>
                <span>My views</span>
                <span className={s.meta()}>
                  {views.length} of {MAX_SAVED_VIEWS}
                </span>
              </div>
              {views.length === 0 && (
                <p className={s.empty()}>
                  Filter the list, then save it to come back in one click.
                </p>
              )}
              {views.map((item) => (
                <ViewRow
                  key={item.id}
                  item={item}
                  isSaved
                  isActive={item.id === activeId}
                  isEdited={item.id === activeId && isEdited}
                  onOpen={() => open(item.id)}
                />
              ))}
            </div>
            {builtIn.length > 0 && (
              <div className={s.section()}>
                <div className={s.heading()}>{builtInTitle}</div>
                {builtIn.map((item) => (
                  <ViewRow
                    key={item.id}
                    item={item}
                    isSaved={false}
                    isActive={item.id === activeId}
                    isEdited={false}
                    onOpen={() => open(item.id)}
                  />
                ))}
              </div>
            )}
            <div className={s.footer()}>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => openDialog('save')}
                disabled={isFull || !(canSaveNew || isEdited || detail)}
              >
                Save as new view…
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => openDialog('edit')}
                disabled={views.length === 0}
              >
                Edit views…
              </Button>
            </div>
          </div>
        </PopoverContent>
      </Popover>
      {isEdited && onSaveChanges ? (
        <Button
          variant="primary"
          className={s.trigger()}
          onClick={onSaveChanges}
        >
          Save
        </Button>
      ) : canSaveNew ? (
        <Button
          variant="secondary"
          className={s.trigger()}
          onClick={() => setDialog('save')}
          disabled={isFull}
        >
          Save view
        </Button>
      ) : null}
      <SaveViewDialog
        isOpen={dialog === 'save'}
        onOpenChange={(next) => setDialog(next ? 'save' : null)}
        suggestedName={suggestedName}
        onSave={onSaveNew}
      />
      <EditViewsDialog
        isOpen={dialog === 'edit'}
        onOpenChange={(next) => setDialog(next ? 'edit' : null)}
        views={views}
        initialId={activeId}
        onOpen={onOpen}
        onRename={onRename}
        onDelete={onDelete}
        onCopyLink={onCopyLink}
        onMove={onMove}
        onSetDefault={onSetDefault}
        defaultLabel={defaultLabel}
      />
    </div>
  );
}
