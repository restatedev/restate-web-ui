import { type RefObject, useEffect, useState } from 'react';
import { Button } from '@restate/ui-button';
import {
  Dropdown,
  DropdownItem,
  DropdownMenu,
  DropdownPopover,
  DropdownTrigger,
} from '@restate/ui-dropdown';
import { Icon, IconName } from '@restate/ui-icons';
import { SaveViewDialog } from '@restate/ui-saved-views';
import { HoverTooltip } from '@restate/ui-tooltip';
import { tv } from '@restate/util-styles';
import type { TargetListener } from './editorTypes';
import type { RunTarget } from './editorTypes';
import {
  findSaved,
  renameQuery,
  saveQuery,
  savedName,
  suggestQueryName,
  unsaveQuery,
  useRunHistory,
} from './history';
import { textButtonStyles } from './RunControls';

type DialogMode = 'save' | 'rename';

const styles = tv({
  slots: {
    savedButton: 'flex min-w-0 items-center gap-1.5',
    savedIcon: 'shrink-0 fill-current text-accent',
    name: 'max-w-40 min-w-0 truncate',
    chevron: 'shrink-0',
  },
});

export function SaveQueryDialog({
  mode,
  sql,
  name,
  onClose,
  onSave,
}: {
  mode: DialogMode | null;
  sql: string;
  name?: string;
  onClose: () => void;
  onSave: (name: string) => void;
}) {
  const isRename = mode === 'rename';
  return (
    <SaveViewDialog
      isOpen={mode !== null}
      onOpenChange={(isOpen) => {
        if (!isOpen) onClose();
      }}
      suggestedName={name ?? suggestQueryName(sql)}
      onSave={onSave}
      title={isRename ? 'Rename saved query' : 'Save query'}
      description={
        isRename
          ? 'The name shows in History and on the start page.'
          : 'Keeps the query under a name, so you can open it again from History or the start page. Saved queries stay in this browser.'
      }
      submitLabel={isRename ? 'Rename' : 'Save query'}
    />
  );
}

export function SaveQueryButton({
  targetRef,
  getTarget,
  isDisabled = false,
}: {
  targetRef: RefObject<TargetListener | null>;
  getTarget: () => RunTarget | undefined;
  isDisabled?: boolean;
}) {
  const s = styles();
  const [target, setTarget] = useState<RunTarget | undefined>(getTarget);
  const [dialog, setDialog] = useState<DialogMode | null>(null);
  useEffect(() => {
    targetRef.current = setTarget;
    return () => {
      targetRef.current = null;
    };
  }, [targetRef]);
  const history = useRunHistory();
  const sql = target?.text ?? '';
  const saved = findSaved(history, sql);
  const name = saved ? savedName(saved) : undefined;
  const dialogNode = (
    <SaveQueryDialog
      mode={dialog}
      sql={sql}
      name={dialog === 'rename' ? name : undefined}
      onClose={() => setDialog(null)}
      onSave={(next) => {
        if (saved && dialog === 'rename') {
          renameQuery(saved.id, next);
        } else {
          saveQuery(sql, next);
        }
      }}
    />
  );
  if (saved) {
    return (
      <>
        <Dropdown>
          <DropdownTrigger>
            <Button
              variant="secondary"
              size="xs"
              className={s.savedButton()}
              aria-label={`Saved as ${name}`}
            >
              <Icon
                name={IconName.Bookmark}
                size="xs"
                className={s.savedIcon()}
              />
              <span className={s.name()}>{name}</span>
              <Icon
                name={IconName.ChevronsUpDown}
                size="xs"
                className={s.chevron()}
              />
            </Button>
          </DropdownTrigger>
          <DropdownPopover placement="top start">
            <DropdownMenu
              aria-label="Saved query"
              onSelect={(key) => {
                if (key === 'rename') {
                  setDialog('rename');
                } else {
                  unsaveQuery(saved.id);
                }
              }}
            >
              <DropdownItem value="rename">Rename…</DropdownItem>
              <DropdownItem value="remove">Remove from saved</DropdownItem>
            </DropdownMenu>
          </DropdownPopover>
        </Dropdown>
        {dialogNode}
      </>
    );
  }
  return (
    <>
      <HoverTooltip content="Keep this query under a name">
        <Button
          variant="secondary"
          size="xs"
          disabled={isDisabled || !sql.trim()}
          onClick={() => setDialog('save')}
          className={textButtonStyles()}
        >
          <Icon name={IconName.Bookmark} size="xs" />
          Save
        </Button>
      </HoverTooltip>
      {dialogNode}
    </>
  );
}
