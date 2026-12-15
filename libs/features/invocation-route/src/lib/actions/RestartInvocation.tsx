import { withConfirmation } from '@restate/ui-dialog';
import { FormEvent } from 'react';
import {
  useGetInvocation,
  useGetCachedInvocationJournalWithInvocationV2,
  useListDeployments,
  useRestartInvocationAsNew,
} from '@restate/data-access-admin-api-hooks';
import { showSuccessNotification } from '@restate/ui-notification';
import { IconName } from '@restate/ui-icons';
import { useRestateContext } from '@restate/features-restate-context';
import { registerTransientQueryParams } from '@restate/util-panel';
import { useSearchParams } from 'react-router';
import { JournalEntryV2 } from '@restate/data-access-admin-api-spec';
import { FormFieldSelect } from '@restate/ui-form-field';
import { ListBoxItem } from '@restate/ui-listbox';
import {
  DeploymentOptionItem,
  useDeploymentOptions,
} from './DeploymentOptions';

import {
  CommandEntryType,
  ENTRY_COMMANDS_NAMES,
  EntryChain,
  EXPAND_INVOCATIONS_PARAM,
  FOCUS_INVOCATION_PARAM,
} from '@restate/features-invocation-ui';

export const RESTART_AS_NEW_INVOCATION_QUERY_PARAM = 'restart-new-invocation';
export const RESTART_AS_NEW_INVOCATION_FROM_QUERY_PARAM =
  'restart-new-invocation-from';
registerTransientQueryParams(RESTART_AS_NEW_INVOCATION_FROM_QUERY_PARAM);

function EntryParams({
  entry,
}: {
  entry: Extract<JournalEntryV2, { category?: 'command' }>;
}) {
  switch (entry.type) {
    case 'Run':
    case 'Sleep':
      return entry.name ? `"${entry.name}"` : null;
    case 'SetState':
      return entry.key ? `"${entry.key}", Value` : null;
    case 'GetEagerState':
    case 'GetState':
    case 'GetLazyState':
    case 'ClearState':
      return entry.key ? `"${entry.key}"` : null;
    case 'Call':
    case 'OneWayCall':
      return [
        entry.name ? `"${entry.name}"` : entry.name,
        [entry.serviceName, entry.serviceKey].filter(Boolean).join('/'),
      ]
        .filter(Boolean)
        .join(', ');
    case 'AttachInvocation':
    case 'Cancel':
      return `"${entry.invocationId}"`;
    case 'Awakeable':
    case 'CompleteAwakeable':
      return `"${entry.id}"`;

    default:
      return null;
  }
}
function RestartInvocationContent() {
  const [searchParams] = useSearchParams();
  const invocationId = searchParams.get(RESTART_AS_NEW_INVOCATION_QUERY_PARAM);
  const startFrom =
    searchParams.get(RESTART_AS_NEW_INVOCATION_FROM_QUERY_PARAM) || '0';

  const { data: invocation } = useGetInvocation(String(invocationId), {
    enabled: Boolean(invocationId),
  });

  const { data: listDeployments } = useListDeployments();
  const {
    options: deployments,
    primary,
    showsRoutes,
  } = useDeploymentOptions(invocation, listDeployments);

  const journalQuery = useGetCachedInvocationJournalWithInvocationV2(
    String(invocationId),
    {
      refetchOnMount: false,
      staleTime: 0,
      enabled: !!invocationId,
    },
  );

  const firstPendingCommand =
    journalQuery.data?.journal?.entries?.findIndex(
      (entry) => entry.category === 'command' && entry.isPending,
    ) || -1;

  return (
    <>
      <FormFieldSelect
        className="mt-4 min-w-xs flex-auto basis-[calc(50%-var(--spacing)*2)] [&_button>*]:max-w-full"
        label={
          <>
            Restart from
            <span slot="description">
              Journal is retained up to and including this action
            </span>
          </>
        }
        placeholder={
          journalQuery.isPending
            ? 'Loading…'
            : 'Select which journal entry to restart from'
        }
        disabled={journalQuery.isPending}
        defaultValue={startFrom}
        name="from"
        required
        dropdownFooter={
          firstPendingCommand !== -1 ? (
            <div className="mt-1 mr-2 mb-2 ml-4">
              Remaining actions unavailable. Restart requires all prior actions
              to be completed.
            </div>
          ) : undefined
        }
      >
        {journalQuery.data?.journal?.entries
          ?.filter(
            (entry, index) =>
              (firstPendingCommand === -1 || index < firstPendingCommand) &&
              entry.category === 'command' &&
              entry.type !== 'Output',
          )
          ?.map((entry, index) => {
            if (entry.type === 'Input') {
              return (
                <ListBoxItem
                  className="w-full max-w-xl"
                  value={'0'}
                  key="input"
                >
                  <div>Beginning</div>
                  <div className="text-xs opacity-70">
                    (retains only the original input)
                  </div>
                </ListBoxItem>
              );
            }
            return (
              <ListBoxItem
                className="w-full max-w-xl"
                value={String(entry.index)}
                key={index}
              >
                <div className="flex items-center gap-1.5 font-mono text-0.5xs">
                  <div className="opacity-70">{entry.commandIndex}</div>
                  <div className="font-medium italic">
                    {ENTRY_COMMANDS_NAMES[entry.type as CommandEntryType]}
                    <span className="inline-flex items-baseline">
                      <span className="opacity-70">(</span>
                      <span className="max-w-[30ch] truncate px-0.5 font-sans text-xs opacity-70">
                        <EntryParams
                          entry={
                            entry as Extract<
                              JournalEntryV2,
                              { category?: 'command' }
                            >
                          }
                        />
                      </span>
                      <span className="opacity-70">)</span>
                      <EntryChain
                        entry={
                          entry as Extract<
                            JournalEntryV2,
                            { category?: 'command' }
                          >
                        }
                      />
                    </span>
                  </div>
                </div>
              </ListBoxItem>
            );
          })}
      </FormFieldSelect>
      <FormFieldSelect
        className="mt-4 min-w-xs flex-auto basis-[calc(50%-var(--spacing)*2)] [&_button>*]:max-w-full"
        label=<>Deployment</>
        placeholder={
          deployments.length > 0
            ? 'Select a deployment'
            : 'No deployments available'
        }
        defaultValue={primary?.deployment.id}
        key={primary?.deployment.id}
        name="deployment"
        required
      >
        {invocation &&
          deployments
            .filter(
              (option) => invocation.pinned_deployment_id || option.isPrimary,
            )
            .map((option) => (
              <DeploymentOptionItem
                key={option.deployment.id}
                option={option}
                showsRoutes={showsRoutes}
                value={option.deployment.id}
              />
            ))}
      </FormFieldSelect>
      <input type="hidden" name="invocation-id" value={invocationId || ''} />
    </>
  );
}

function RestartAlert() {
  return (
    <>
      This creates a new invocation with the journal retained up to the selected
      action, leaving the original unchanged. The new invocation will have a{' '}
      <span className="font-semibold">different ID</span>, and after a
      successful restart you'll be{' '}
      <span className="font-semibold">redirected</span> to it.
    </>
  );
}

export const RestartInvocation = withConfirmation({
  queryParam: RESTART_AS_NEW_INVOCATION_QUERY_PARAM,
  shouldShowSkipConfirmation: false,
  userPreferenceId: 'skip-restart-action-dialog',
  onCloseQueryParam: (searchParams) => {
    searchParams.delete(RESTART_AS_NEW_INVOCATION_FROM_QUERY_PARAM);
    searchParams.delete(RESTART_AS_NEW_INVOCATION_QUERY_PARAM);
    return searchParams;
  },
  useMutation: useRestartInvocationAsNew,
  getFormData: function (...args: string[]) {
    const [invocationId] = args;
    const formData = new FormData();
    formData.append('invocation-id', String(invocationId));
    return formData;
  },
  ToastCountDownMessage: ({ formData }) => {
    const id = String(formData.get('invocation-id'));
    return (
      <>
        Restarting a new invocation from{' '}
        <code className="font-semibold">
          {id.substring(0, 8)}…{id.slice(-5)}
        </code>
      </>
    );
  },
  ToastErrorMessage: ({ formData }) => {
    const id = String(formData.get('invocation-id'));
    return (
      <>
        Failed to restart{' '}
        <code className="font-semibold">
          {id.substring(0, 8)}…{id.slice(-5)}
        </code>
      </>
    );
  },
  getQueryParamValue: function (input) {
    if (input instanceof URLSearchParams) {
      return input.get(RESTART_AS_NEW_INVOCATION_QUERY_PARAM);
    } else {
      return input.get('invocation-id') as string;
    }
  },

  getUseMutationInput: function (input) {
    if (input instanceof URLSearchParams) {
      return input.get(RESTART_AS_NEW_INVOCATION_QUERY_PARAM);
    } else {
      return input.get('invocation-id') as string;
    }
  },

  useHelpers: () => {
    const { baseUrl } = useRestateContext();
    return { baseUrl };
  },

  onSubmit: (mutate, event: FormEvent<HTMLFormElement> | FormData) => {
    let formData: FormData;

    if (event instanceof FormData) {
      formData = event;
    } else {
      event.preventDefault();
      formData = new FormData(event.currentTarget);
    }

    const deployment = formData.get('deployment');
    const fromValue = Number(formData.get('from'));
    const from = !isNaN(fromValue) ? fromValue : undefined;
    const invocationId = formData.get('invocation-id');

    mutate({
      parameters: {
        path: { invocation_id: String(invocationId) },
        query: {
          ...(deployment &&
            from && {
              deployment: String(deployment),
            }),
          from,
        },
      },
    });
  },

  title: 'Restart as new Invocation',
  icon: IconName.Restart,
  description: (
    <p>Are you sure you want to restart this invocation as a new one?</p>
  ),
  alertIntent: 'info',
  alertContent: <RestartAlert />,
  submitText: 'Restart',
  formMethod: 'PATCH',
  formAction: (invocation_id) => `/invocations/${invocation_id}/restart-as-new`,

  Content: RestartInvocationContent,

  onSuccess: (
    data,
    _variables,
    _context,
    { navigate, searchParams, baseUrl },
  ) => {
    const invocationId = _variables.parameters?.path.invocation_id;
    const newInvocationId = data?.new_invocation_id;
    if (newInvocationId) {
      // When the dialog param is in the URL, the current history entry is the
      // dialog-open one (pushed by the trigger, on top of the clean source
      // page) — replace it so back from the new invocation lands on the clean
      // source page, not the open dialog. Without the param (skip-confirmation
      // trigger path), the current entry is the real source page: push.
      const isDialogEntry = searchParams.has(
        RESTART_AS_NEW_INVOCATION_QUERY_PARAM,
      );
      searchParams.delete(RESTART_AS_NEW_INVOCATION_QUERY_PARAM);
      searchParams.delete(RESTART_AS_NEW_INVOCATION_FROM_QUERY_PARAM);
      searchParams.delete(EXPAND_INVOCATIONS_PARAM);
      searchParams.delete(FOCUS_INVOCATION_PARAM);
      navigate(
        {
          pathname: `${baseUrl}/invocations/${newInvocationId}`,
          search: searchParams.toString(),
        },
        { replace: isDialogEntry },
      );
      showSuccessNotification(
        <p>
          <code className="font-semibold">
            {newInvocationId.substring(0, 8)}…{newInvocationId.slice(-5)}
          </code>{' '}
          was created as the new invocation after restarting{' '}
          <code>
            {invocationId?.substring(0, 8)}…{invocationId?.slice(-5)}
          </code>
          .
        </p>,
      );
    }
  },
});
