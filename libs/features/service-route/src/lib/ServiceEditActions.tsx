import {
  SERVICE_ACCESS_EDIT,
  SERVICE_RETENTION_EDIT,
  SERVICE_TIMEOUT_EDIT,
} from '@restate/features-service-details';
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
import { HoverTooltip } from '@restate/ui-tooltip';
import { tv } from '@restate/util-styles';
import { useSearchParams } from 'react-router';
import { SERVICE_TAG_QUERY_PARAM } from '@restate/util-panel';

const EDIT_ACTIONS = [
  { key: SERVICE_ACCESS_EDIT, label: 'Access…', icon: IconName.ShieldCheck },
  { key: SERVICE_RETENTION_EDIT, label: 'Retention…', icon: IconName.History },
  { key: SERVICE_TIMEOUT_EDIT, label: 'Timeouts…', icon: IconName.Timer },
];

const styles = tv({
  slots: {
    trigger:
      'flex items-center gap-1 rounded-lg px-2 py-0.5 text-[0.9375rem] text-accent disabled:text-subtle',
    chevron: 'h-[1em] w-[1em] shrink-0 text-muted',
    pencil: 'h-[0.9em] w-[0.9em] shrink-0',
  },
});

const DISABLED_REASON =
  'Configuration can only be edited at the service level. Deselect the handler to edit the service configuration.';

export function ServiceEditActions({
  service,
  tag,
  isReadonly,
}: {
  service: string;
  tag?: string;
  isReadonly: boolean;
}) {
  const [, setSearchParams] = useSearchParams();
  const s = styles();
  const trigger = (
    <Button
      variant="secondary"
      className={s.trigger()}
      disabled={isReadonly}
      aria-label="Edit configuration"
    >
      <Icon name={IconName.Pencil} tone="dimmed" className={s.pencil()} />
      <span>Edit</span>
      <Icon name={IconName.ChevronsUpDown} className={s.chevron()} />
    </Button>
  );

  if (isReadonly) {
    return (
      <HoverTooltip
        content={DISABLED_REASON}
        contentClassName="max-w-56 break-normal"
      >
        {trigger}
      </HoverTooltip>
    );
  }

  return (
    <Dropdown>
      <DropdownTrigger>{trigger}</DropdownTrigger>
      <DropdownPopover placement="bottom end">
        <DropdownSection title="Edit configuration">
          <DropdownMenu
            onSelect={(key) =>
              setSearchParams(
                (old) => {
                  old.set(key, service);
                  if (tag) {
                    old.set(SERVICE_TAG_QUERY_PARAM, tag);
                  }
                  return old;
                },
                { preventScrollReset: true },
              )
            }
          >
            {EDIT_ACTIONS.map((action) => (
              <DropdownItem key={action.key} value={action.key}>
                <Icon name={action.icon} size="sm" tone="dimmed" />
                {action.label}
              </DropdownItem>
            ))}
          </DropdownMenu>
        </DropdownSection>
      </DropdownPopover>
    </Dropdown>
  );
}
