import { Invocation } from '@restate/data-access-admin-api-spec';
import { DropdownItem } from '@restate/ui-dropdown';
import { Link } from '@restate/ui-link';
import { tv } from '@restate/util-styles';
import { SplitButton } from '@restate/ui-split-button';
import { Icon, IconName } from '@restate/ui-icons';
import { KillInvocation } from './KillInvocation';
import { CancelInvocation } from './CancelInvocation';
import { PurgeInvocation } from './PurgeInvocation';
import { RestartInvocation } from './RestartInvocation';
import { RetryNowInvocation } from './RetryNowInvocation';
import { ResumeInvocation } from './ResumeInvocation';
import { PauseInvocation } from './PauseInvocation';
import { ActionText } from '@restate/ui-action-text';
import { withConfirmation } from '@restate/ui-dialog';
import type { ReactNode } from 'react';
import { RestartWorkflow } from './RestartWorkflow';

interface ActionConfig {
  key: string;
  condition: (invocation: Invocation) => boolean;
  component: ReturnType<typeof withConfirmation>;
  icon: IconName;
  label: string;
  destructive: boolean;
  isPrimary?: (invocation: Invocation) => boolean;
}

export const isRestateAsNewSupported = (invocation: Invocation) => {
  const isCompleted = Boolean(invocation.completion_result);
  const isNotWorkflow = invocation.target_service_ty !== 'workflow';
  return Boolean(invocation.journal_size && isNotWorkflow && isCompleted);
};

export const isRestateAsNewWorkflowSupported = (invocation: Invocation) => {
  const isCompleted = Boolean(invocation.completion_result);
  const isWorkflow = invocation.target_service_ty === 'workflow';
  return Boolean(invocation.journal_size && isWorkflow && isCompleted);
};

const ACTION_CONFIGS: ActionConfig[] = [
  {
    key: 'resume',
    condition: (invocation) => invocation.status === 'paused',
    component: ResumeInvocation,
    icon: IconName.Resume,
    label: 'Resume',
    destructive: false,
    isPrimary: (invocation) => invocation.status === 'paused',
  },
  {
    key: 'retryNow',
    condition: (invocation) => invocation.status === 'backing-off',
    component: RetryNowInvocation,
    icon: IconName.RetryNow,
    label: 'Retry now',
    destructive: false,
  },
  {
    key: 'cancel',
    condition: (invocation) => !invocation.completion_result,
    component: CancelInvocation,
    icon: IconName.Cancel,
    label: 'Cancel',
    destructive: true,
    isPrimary: (invocation) => {
      const isCompleted = Boolean(invocation.completion_result);
      const isPaused = invocation.status === 'paused';
      return !isPaused && !isRestateAsNewSupported(invocation) && !isCompleted;
    },
  },
  {
    key: 'pause',
    condition: (invocation) =>
      !invocation.completion_result &&
      !['paused', 'ready', 'new', 'scheduled'].includes(invocation.status),
    component: PauseInvocation,
    icon: IconName.Pause,
    label: 'Pause',
    destructive: true,
  },
  {
    key: 'kill',
    condition: (invocation) => !invocation.completion_result,
    component: KillInvocation,
    icon: IconName.Kill,
    label: 'Kill',
    destructive: true,
  },
  {
    key: 'restart',
    condition: (invocation) => {
      return isRestateAsNewSupported(invocation);
    },
    component: RestartInvocation,
    icon: IconName.Restart,
    label: 'Restart as new',
    destructive: false,
    isPrimary: (invocation) => {
      return isRestateAsNewSupported(invocation);
    },
  },
  {
    key: 'restart-workflow',
    condition: (invocation) => {
      return isRestateAsNewWorkflowSupported(invocation);
    },
    component: RestartWorkflow,
    icon: IconName.Restart,
    label: 'Restart as new',
    destructive: false,
    isPrimary: (invocation) => {
      return isRestateAsNewWorkflowSupported(invocation);
    },
  },
  {
    key: 'purge',
    condition: (invocation) => Boolean(invocation.completion_result),
    component: PurgeInvocation,
    icon: IconName.Trash,
    label: 'Purge',
    destructive: true,
    isPrimary: (invocation) => {
      const isCompleted = Boolean(invocation.completion_result);
      const isPaused = invocation.status === 'paused';
      return isCompleted && !isRestateAsNewSupported(invocation) && !isPaused;
    },
  },
];

const mainButtonStyles = tv({
  base: 'flex translate-x-px items-center gap-1 rounded-l-md rounded-r-none px-2 py-0.5 [font-size:inherit] [line-height:inherit] whitespace-nowrap',
  variants: {
    mini: {
      true: 'invisible absolute right-full z-2 drop-shadow-[-20px_2px_4px_--theme(--background-color-muted/50%)] group-hover:visible',
      false: '',
      // Responsive: hide the primary button below md so only the chevron
      // (dropdown) shows; full split button at md+.
      md: 'max-md:hidden',
    },
    destructive: {
      true: 'text-danger',
      false: 'text-accent',
    },
  },
});

function ActionItems({ invocation }: { invocation: Invocation }) {
  return ACTION_CONFIGS.filter((config) => config.condition(invocation)).map(
    (config) => (
      <config.component.Trigger
        formData={config.component.getFormData(invocation.id)}
        key={config.key}
      >
        <DropdownItem key={config.key} destructive={config.destructive}>
          <Icon name={config.icon} size="sm" tone="dimmed" />
          <ActionText hasFollowup={config.component.hasFollowup()}>
            {config.label}
          </ActionText>
        </DropdownItem>
      </config.component.Trigger>
    ),
  );
}

function getPrimaryAction(invocation: Invocation): ActionConfig | undefined {
  return ACTION_CONFIGS.find((config) => config.isPrimary?.(invocation));
}

export function Actions({
  invocation,
  mini = true,
  className,
  splitClassName,
  extraMenuItems,
  onSelect,
}: {
  invocation?: Invocation;
  mini?: boolean | 'md';
  className?: string;
  splitClassName?: string;
  extraMenuItems?: ReactNode;
  onSelect?: (key: string) => void;
}) {
  if (!invocation) {
    return null;
  }

  const primaryAction = getPrimaryAction(invocation);

  return (
    <SplitButton
      mini={mini}
      className={className}
      menus={
        <>
          <ActionItems invocation={invocation} />
          {extraMenuItems}
        </>
      }
      onSelect={onSelect}
      splitClassName={splitClassName}
    >
      {primaryAction && (
        <primaryAction.component.Trigger
          formData={primaryAction.component.getFormData(invocation.id)}
        >
          <Link
            variant="secondary-button"
            className={mainButtonStyles({
              mini,
              destructive: primaryAction.destructive,
              className,
            })}
          >
            <Icon
              name={primaryAction.icon}
              tone="dimmed"
              className="h-[0.9em] w-[0.9em] shrink-0 max-[375px]:hidden"
            />
            <ActionText hasFollowup={primaryAction.component.hasFollowup()}>
              {primaryAction.label}
            </ActionText>
          </Link>
        </primaryAction.component.Trigger>
      )}
    </SplitButton>
  );
}
