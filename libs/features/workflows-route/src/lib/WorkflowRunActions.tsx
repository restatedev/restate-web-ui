import type { Invocation } from '@restate/data-access-admin-api-spec';
import { Actions } from '@restate/features-invocation-route';
import {
  StateMenuItems,
  useStateAction,
} from '@restate/features-state-object-route';
import { DropdownSeparator } from '@restate/ui-dropdown';

export interface WorkflowRunActionsProps {
  row: {
    service: string;
    key: string;
    scope?: string;
    invocation: Invocation;
  };
}

export function WorkflowRunActions({ row }: WorkflowRunActionsProps) {
  const onStateAction = useStateAction({
    service: row.service,
    serviceKey: row.key,
    scope: row.scope,
  });
  return (
    <Actions
      invocation={row.invocation}
      extraMenuItems={
        <>
          <DropdownSeparator />
          <StateMenuItems />
        </>
      }
      onSelect={onStateAction}
    />
  );
}
