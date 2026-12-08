import { useState } from 'react';
import {
  Button as AriaButton,
  DropIndicator,
  GridList,
  GridListItem,
  useDragAndDrop,
  type Selection,
} from 'react-aria-components';
import { Badge } from '@restate/ui-badge';
import { Button } from '@restate/ui-button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogTitle,
} from '@restate/ui-dialog';
import { FilterChipSummary } from '@restate/ui-filter-builder';
import { FormFieldInput, Switch } from '@restate/ui-form-field';
import { Icon, IconName } from '@restate/ui-icons';
import { Section, SectionContent } from '@restate/ui-section';
import { tv } from '@restate/util-styles';
import {
  cleanViewName,
  MAX_SAVED_VIEW_NAME_LENGTH,
  MAX_SAVED_VIEWS,
} from './savedViewsStore';

export interface SavedViewFilterDetail {
  label: string;
  operation?: string;
  value?: string;
}

export interface SavedViewDetail {
  label: string;
  values: (string | SavedViewFilterDetail)[];
  emptyText?: string;
}

export interface EditableView {
  id: string;
  name: string;
  isDefault?: boolean;
  details?: SavedViewDetail[];
}

export type SavedViewDropPosition = 'before' | 'after';

const styles = tv({
  slots: {
    body: 'mt-1 grid min-h-80 grid-cols-[14rem_1fr] items-start gap-4',
    listFrame: 'rounded-xl bg-canvas p-1.5',
    detailsContent: 'p-4',
    list: 'flex max-h-[55vh] flex-col gap-0.5 overflow-y-auto outline-none',
    item: 'flex h-8 min-w-0 cursor-default items-center gap-1.5 rounded-lg pr-2 pl-0.5 text-0.5xs text-primary outline-offset-[-2px] hover:bg-surface/60 focus-visible:outline-2 focus-visible:outline-focus selected:bg-surface selected:font-medium selected:shadow-xs selected:ring-1 selected:ring-default dragging:opacity-50',
    handle:
      'flex h-6 w-4 shrink-0 cursor-grab items-center justify-center rounded text-subtle outline-none hover:text-tertiary focus-visible:outline-2 focus-visible:outline-focus',
    itemIcon: 'shrink-0 opacity-60',
    itemName: 'min-w-0 flex-1 truncate',
    indicator: 'mx-2 h-0.5 rounded-full outline-none',
    detail: 'flex min-w-0 flex-col gap-4',
    facts: 'grid grid-cols-[5rem_1fr] items-baseline gap-x-4 gap-y-3 text-sm',
    factLabel: 'text-muted',
    factValue: 'min-w-0 text-primary',
    chips: 'flex min-w-0 flex-wrap gap-1',
    value: 'min-w-0',
    empty: 'text-subtle',
    actions: 'flex flex-wrap items-center gap-2',
    spacer: 'flex-1',
    confirm:
      'flex min-w-0 flex-1 items-center gap-2 rounded-lg border border-danger-strong/10 bg-danger-subtle py-1 pr-1 pl-3 text-sm',
    confirmText: 'min-w-0 flex-1 truncate text-danger-strong',
    none: 'py-2 text-sm text-muted',
  },
  variants: {
    isDropTarget: { true: { indicator: 'bg-accent' } },
  },
});

function DetailValue({ detail }: { detail: SavedViewDetail }) {
  const s = styles();
  if (detail.values.length === 0) {
    return <span className={s.empty()}>{detail.emptyText ?? 'None'}</span>;
  }
  if (detail.values.every((value) => typeof value === 'string')) {
    return <span className={s.value()}>{detail.values.join(', ')}</span>;
  }
  return (
    <div className={s.chips()}>
      {detail.values.map((value, index) =>
        typeof value === 'string' ? (
          <span key={index} className={s.value()}>
            {value}
          </span>
        ) : (
          <FilterChipSummary key={index} {...value} />
        ),
      )}
    </div>
  );
}

function ViewDetails({
  view,
  onRename,
  onOpen,
  onDelete,
  onCopyLink,
  onSetDefault,
  defaultLabel,
}: {
  view: EditableView;
  onRename: (name: string) => void;
  onOpen?: () => void;
  onDelete: () => void;
  onCopyLink?: () => void;
  onSetDefault?: (isDefault: boolean) => void;
  defaultLabel?: string;
}) {
  const [isDeleting, setDeleting] = useState(false);
  const s = styles();
  const commit = (value: string) => {
    const name = cleanViewName(value);
    if (name && name !== view.name) onRename(name);
  };

  return (
    <div className={s.detail()}>
      <FormFieldInput
        key={`${view.id}:${view.name}`}
        name="name"
        label="Name"
        defaultValue={view.name}
        maxLength={MAX_SAVED_VIEW_NAME_LENGTH}
        onBlur={(event) => commit(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            commit((event.target as HTMLInputElement).value);
          }
        }}
      />
      {view.details && view.details.length > 0 && (
        <dl className={s.facts()}>
          {view.details.map((detail) => (
            <div key={detail.label} className="contents">
              <dt className={s.factLabel()}>{detail.label}</dt>
              <dd className={s.factValue()}>
                <DetailValue detail={detail} />
              </dd>
            </div>
          ))}
        </dl>
      )}
      {onSetDefault && (
        <Switch isSelected={Boolean(view.isDefault)} onChange={onSetDefault}>
          {defaultLabel ?? 'Open this view by default'}
        </Switch>
      )}
      <div className={s.actions()}>
        {isDeleting ? (
          <div className={s.confirm()}>
            <span className={s.confirmText()}>Delete “{view.name}”?</span>
            <Button
              variant="secondary"
              size="xs"
              onClick={() => setDeleting(false)}
            >
              Cancel
            </Button>
            <Button variant="destructive" size="xs" onClick={onDelete}>
              Delete
            </Button>
          </div>
        ) : (
          <>
            {onOpen && (
              <Button variant="secondary" size="sm" onClick={onOpen}>
                Open
              </Button>
            )}
            {onCopyLink && (
              <Button variant="secondary" size="sm" onClick={onCopyLink}>
                Copy link
              </Button>
            )}
            <span className={s.spacer()} />
            <Button
              variant="ghost"
              aria-label={`Delete ${view.name}`}
              onClick={() => setDeleting(true)}
            >
              Delete
            </Button>
          </>
        )}
      </div>
    </div>
  );
}

export interface EditViewsDialogProps {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  views: EditableView[];
  initialId?: string;
  defaultLabel?: string;
  onOpen?: (id: string) => void;
  onRename: (id: string, name: string) => void;
  onDelete: (id: string) => void;
  onCopyLink?: (id: string) => void;
  onMove?: (
    ids: string[],
    targetId: string,
    position: SavedViewDropPosition,
  ) => void;
  onSetDefault?: (id: string | undefined) => void;
}

export function EditViewsDialog({
  isOpen,
  onOpenChange,
  views,
  initialId,
  defaultLabel,
  onOpen,
  onRename,
  onDelete,
  onCopyLink,
  onMove,
  onSetDefault,
}: EditViewsDialogProps) {
  const [pickedId, setPickedId] = useState<string>();
  const s = styles();
  const selected =
    views.find(({ id }) => id === pickedId) ??
    views.find(({ id }) => id === initialId) ??
    views[0];
  const changeOpen = (next: boolean) => {
    if (!next) setPickedId(undefined);
    onOpenChange(next);
  };
  const { dragAndDropHooks } = useDragAndDrop({
    getItems: (keys) => [...keys].map((key) => ({ 'text/plain': String(key) })),
    onReorder: (event) =>
      onMove?.(
        [...event.keys].map(String),
        String(event.target.key),
        event.target.dropPosition === 'before' ? 'before' : 'after',
      ),
    renderDropIndicator: (target) => (
      <DropIndicator
        target={target}
        className={({ isDropTarget }) => styles({ isDropTarget }).indicator()}
      />
    ),
  });
  const select = (keys: Selection) => {
    if (keys === 'all') return;
    const [key] = keys;
    if (key !== undefined) setPickedId(String(key));
  };

  return (
    <Dialog open={isOpen} onOpenChange={changeOpen}>
      <DialogContent className="max-w-3xl" surface="edit-views">
        <div className="flex flex-col gap-2">
          <DialogTitle>Edit views</DialogTitle>
          <p className="text-sm text-muted">
            {views.length} of {MAX_SAVED_VIEWS} views, saved in this browser.
            {onMove && views.length > 1 && ' Drag to change their order.'}
          </p>
          {selected ? (
            <div className={s.body()}>
              <div className={s.listFrame()}>
                <GridList
                  aria-label="My views"
                  items={views}
                  selectionMode="single"
                  selectionBehavior="replace"
                  disallowEmptySelection
                  selectedKeys={[selected.id]}
                  onSelectionChange={select}
                  dragAndDropHooks={onMove ? dragAndDropHooks : undefined}
                  className={s.list()}
                >
                  {(view) => (
                    <GridListItem
                      id={view.id}
                      textValue={view.name}
                      className={s.item()}
                    >
                      {onMove ? (
                        <AriaButton
                          slot="drag"
                          aria-label={`Move ${view.name}`}
                          className={s.handle()}
                        >
                          <Icon name={IconName.GripVertical} size="xs" />
                        </AriaButton>
                      ) : (
                        <span className={s.handle()} />
                      )}
                      <Icon
                        name={IconName.Bookmark}
                        size="sm"
                        className={s.itemIcon()}
                      />
                      <span className={s.itemName()}>{view.name}</span>
                      {view.isDefault && (
                        <Badge size="xs" intent="info">
                          Default
                        </Badge>
                      )}
                    </GridListItem>
                  )}
                </GridList>
              </div>
              <Section>
                <SectionContent className={s.detailsContent()}>
                  <ViewDetails
                    key={selected.id}
                    view={selected}
                    defaultLabel={defaultLabel}
                    onRename={(name) => onRename(selected.id, name)}
                    onOpen={
                      onOpen &&
                      (() => {
                        changeOpen(false);
                        onOpen(selected.id);
                      })
                    }
                    onDelete={() => {
                      const index = views.indexOf(selected);
                      setPickedId(views[index + 1]?.id ?? views[index - 1]?.id);
                      onDelete(selected.id);
                    }}
                    onCopyLink={onCopyLink && (() => onCopyLink(selected.id))}
                    onSetDefault={
                      onSetDefault &&
                      ((isDefault) =>
                        onSetDefault(isDefault ? selected.id : undefined))
                    }
                  />
                </SectionContent>
              </Section>
            </div>
          ) : (
            <p className={s.none()}>No views left.</p>
          )}
          <DialogFooter>
            <div className="flex gap-2">
              <DialogClose>
                <Button variant="primary" className="flex-auto">
                  Done
                </Button>
              </DialogClose>
            </div>
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  );
}
