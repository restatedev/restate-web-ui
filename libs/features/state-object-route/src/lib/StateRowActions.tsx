import { useEditStateContext } from '@restate/features-edit-state';
import { Button } from '@restate/ui-button';
import { DropdownItem } from '@restate/ui-dropdown';
import { Icon, IconName } from '@restate/ui-icons';
import { SplitButton } from '@restate/ui-split-button';
import { tv } from '@restate/util-styles';

const styles = tv({
  slots: {
    root: 'flex min-w-0 items-center justify-end',
    trigger:
      'invisible absolute right-full z-2 translate-x-px rounded-l-md rounded-r-none px-2 py-0.5 [font-size:inherit] [line-height:inherit] group-focus-within:visible group-hover:visible',
  },
});

export interface StateRowActionsProps {
  service: string;
  serviceKey: string;
  scope?: string;
}

const EDIT_STATE = 'edit-state';
const DELETE_STATE = 'delete-state';

export function useStateAction({
  service,
  serviceKey,
  scope,
}: StateRowActionsProps) {
  const setEditState = useEditStateContext();
  return (action: string) => {
    if (action !== EDIT_STATE && action !== DELETE_STATE) return;
    setEditState({
      isEditing: true,
      isDeleting: action === DELETE_STATE,
      objectKey: serviceKey,
      service,
      resolveCodecMetadata: true,
      scope,
    });
  };
}

export function StateMenuItems() {
  return (
    <>
      <DropdownItem value={EDIT_STATE}>
        <Icon name={IconName.Pencil} size="sm" tone="dimmed" />
        Edit state…
      </DropdownItem>
      <DropdownItem destructive value={DELETE_STATE}>
        <Icon name={IconName.Trash} size="sm" tone="dimmed" />
        Delete state…
      </DropdownItem>
    </>
  );
}

export function StateRowActions(props: StateRowActionsProps) {
  const s = styles();
  const onSelect = useStateAction(props);

  return (
    <div className={s.root()}>
      <SplitButton
        mini
        menus={<StateMenuItems />}
        splitClassName="rounded-r-lg px-1.5 py-1"
        onSelect={onSelect}
      >
        <Button
          variant="secondary"
          onClick={() => onSelect(EDIT_STATE)}
          className={s.trigger()}
        >
          Edit state
        </Button>
      </SplitButton>
    </div>
  );
}
