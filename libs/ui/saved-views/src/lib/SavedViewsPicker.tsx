import { useEffect, useRef, useState } from 'react';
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
  details?: SavedViewDetail[];
  isDefault?: boolean;
}

export interface SavedViewsPickerProps {
  label: string;
  sharedName?: string;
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
    group:
      'inline-flex min-w-33.5 shrink-0 rounded-lg shadow-xs pointer-coarse:min-w-31.5',
    trigger: 'relative min-w-0 gap-2 shadow-none',
    save: 'relative min-w-0 flex-1 gap-1 rounded-r-none px-2.5 whitespace-nowrap shadow-none focus-visible:z-10 pointer-coarse:px-1',
    saveIcon: 'shrink-0 text-muted pointer-coarse:hidden',
    icon: 'aspect-square shrink-0 opacity-70',
    label: 'min-w-0 flex-1 truncate text-left font-medium',
    detail: 'shrink-0 text-muted max-sm:sr-only',
    chevron: 'shrink-0 opacity-80',
    dot: 'absolute -top-0.75 -right-0.75',
    panel:
      'flex max-h-[min(36rem,70vh)] w-72 flex-col gap-2 overflow-y-auto p-1.5',
    section: 'flex flex-col',
    heading:
      'flex items-baseline justify-between px-2 pt-1 pb-1 text-xs font-semibold text-muted',
    meta: 'font-normal',
    empty: 'px-2 pb-1 text-xs text-muted',
    sharedName: 'px-2 pb-1 text-0.5xs wrap-anywhere text-primary',
    saveActions: 'flex flex-col border-b border-default pb-1.5',
    action: 'w-full justify-start',
    footer: 'border-t border-default pt-1.5',
  },
  variants: {
    split: {
      true: {
        group: 'w-33.5 pointer-coarse:w-31.5',
        trigger:
          'w-7.5 shrink-0 rounded-l-none border-l-0 px-0 pointer-coarse:w-11',
      },
      false: {
        group: 'max-w-64 max-sm:max-w-[40vw] xl:max-w-80',
        trigger: 'flex-auto',
      },
    },
  },
});

const rowStyles = tv({
  slots: {
    row: 'flex h-8 w-full min-w-0 items-center gap-2 rounded-lg px-2 text-left text-0.5xs text-primary outline-offset-[-2px] hover:bg-tint-subtle focus-visible:outline-2 focus-visible:outline-focus',
    icon: 'shrink-0 opacity-60',
    name: 'min-w-0 flex-1 truncate',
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
      {isActive && <Icon name={IconName.Check} size="sm" />}
    </button>
  );
}

export function SavedViewsPicker({
  label,
  sharedName,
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
  const isSaved = views.some(({ id }) => id === activeId);
  const isFull = views.length >= MAX_SAVED_VIEWS;
  const split = canSaveNew && !isSaved;
  const s = styles({ split });
  const groupRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const returnToPicker = useRef(false);
  useEffect(() => {
    if (returnToPicker.current && !split) {
      triggerRef.current?.focus({ preventScroll: true });
    }
    returnToPicker.current = false;
  }, [split]);
  const openDialog = (next: 'save' | 'edit') => {
    setOpen(false);
    setDialog(next);
  };
  const open = (id: string) => {
    setOpen(false);
    onOpen(id);
  };

  return (
    <>
      <div className={s.group()} ref={groupRef}>
        {split && (
          <Button
            variant="secondary"
            size="lg"
            className={s.save()}
            aria-description={sharedName}
            onClick={() => openDialog('save')}
            disabled={isFull}
          >
            <Icon name={IconName.Bookmark} size="sm" className={s.saveIcon()} />
            Save view
          </Button>
        )}
        <Popover isOpen={isOpen} onOpenChange={setOpen}>
          <PopoverTrigger>
            <Button
              variant="secondary"
              size="lg"
              className={s.trigger()}
              ref={triggerRef}
              data-saved-views-trigger
              aria-label={
                split
                  ? 'Views'
                  : isEdited
                    ? [label, detail, 'unsaved changes']
                        .filter(Boolean)
                        .join(', ')
                    : undefined
              }
            >
              {!split && (
                <>
                  <Icon
                    name={isSaved ? IconName.Bookmark : IconName.ListFilter}
                    size="sm"
                    className={s.icon()}
                  />
                  <span className={s.label()} title={label}>
                    {label}
                  </span>
                  {detail && <span className={s.detail()}>› {detail}</span>}
                </>
              )}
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
          <PopoverContent placement="bottom start" triggerRef={groupRef}>
            <div className={s.panel()}>
              {split && sharedName && (
                <div className={s.section()}>
                  <div className={s.heading()}>Shared view</div>
                  <p className={s.sharedName()}>{sharedName}</p>
                </div>
              )}
              {(isEdited || detail) && (
                <div className={s.saveActions()}>
                  {isEdited && onSaveChanges && (
                    <Button
                      variant="ghost"
                      size="lg"
                      className={s.action()}
                      onClick={() => {
                        setOpen(false);
                        onSaveChanges();
                      }}
                    >
                      <Icon name={IconName.Bookmark} size="sm" />
                      Save changes
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    size="lg"
                    className={s.action()}
                    onClick={() => openDialog('save')}
                    disabled={isFull}
                  >
                    <Icon name={IconName.Plus} size="sm" />
                    Save as new view…
                  </Button>
                </div>
              )}
              <div className={s.section()}>
                <div className={s.heading()}>
                  <span>My views</span>
                  {isFull && (
                    <span className={s.meta()}>
                      {views.length} of {MAX_SAVED_VIEWS}
                    </span>
                  )}
                </div>
                {isFull && (
                  <p className={s.empty()}>
                    Remove a view in Edit views to save another.
                  </p>
                )}
                {views.length === 0 && (
                  <p className={s.empty()}>
                    Save filters to reopen them in one click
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
              {views.length > 0 && (
                <div className={s.footer()}>
                  <Button
                    variant="ghost"
                    size="lg"
                    className={s.action()}
                    onClick={() => openDialog('edit')}
                  >
                    <Icon name={IconName.Pencil} size="sm" />
                    Edit views…
                  </Button>
                </div>
              )}
            </div>
          </PopoverContent>
        </Popover>
      </div>
      <SaveViewDialog
        isOpen={dialog === 'save'}
        onOpenChange={(next) => setDialog(next ? 'save' : null)}
        suggestedName={suggestedName}
        description={
          isSaved
            ? 'Saves these filters, sort and columns in a separate view in this browser. The original view stays unchanged.'
            : undefined
        }
        onSave={(name) => {
          returnToPicker.current = split;
          onSaveNew(name);
        }}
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
    </>
  );
}
