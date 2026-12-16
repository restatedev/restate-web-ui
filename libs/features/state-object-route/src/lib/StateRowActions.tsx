import { useEditStateContext } from '@restate/features-edit-state';
import { Button } from '@restate/ui-button';
import { DropdownItem } from '@restate/ui-dropdown';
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
  hasState?: boolean;
}

export function StateRowActions({
  service,
  serviceKey,
  scope,
  hasState = true,
}: StateRowActionsProps) {
  const s = styles();
  const setEditState = useEditStateContext();
  const open = (isDeleting: boolean) =>
    setEditState({
      isEditing: true,
      isDeleting,
      objectKey: serviceKey,
      service,
      resolveCodecMetadata: true,
      scope,
    });

  return (
    <div className={s.root()}>
      <SplitButton
        mini
        menus={
          <>
            <DropdownItem value="edit">Edit state…</DropdownItem>
            {hasState && (
              <DropdownItem destructive value="delete">
                Delete state…
              </DropdownItem>
            )}
          </>
        }
        splitClassName="rounded-r-lg px-1.5 py-1"
        onSelect={(key) => open(key === 'delete')}
      >
        <Button
          variant="secondary"
          onClick={() => open(false)}
          className={s.trigger()}
        >
          Edit state
        </Button>
      </SplitButton>
    </div>
  );
}
