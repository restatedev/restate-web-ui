import { withConfirmation } from '@restate/ui-dialog';
import { FormEvent } from 'react';
import {
  useGetInvocation,
  useListDeployments,
  useResumeInvocation,
} from '@restate/data-access-admin-api-hooks';
import { showSuccessNotification } from '@restate/ui-notification';
import { FormFieldSelect } from '@restate/ui-form-field';
import { IconName } from '@restate/ui-icons';
import { useSearchParams } from 'react-router';
import {
  DeploymentOptionItem,
  useDeploymentOptions,
} from './DeploymentOptions';

const RESUME_INVOCATION_QUERY_PARAM = 'resume-invocation';
const KEEP_DEPLOYMENT = 'Keep';
const LATEST_DEPLOYMENT = 'Latest';

function ResumeInvocationContent() {
  const [searchParams] = useSearchParams();
  const invocationId = searchParams.get(RESUME_INVOCATION_QUERY_PARAM);

  const { data: invocation } = useGetInvocation(String(invocationId), {
    enabled: Boolean(invocationId),
  });

  const { data: listDeployments } = useListDeployments({
    refetchOnMount: true,
    staleTime: 0,
  });
  const {
    options: deployments,
    primary,
    showsRoutes,
  } = useDeploymentOptions(invocation, listDeployments);
  const isPinned = Boolean(invocation?.pinned_deployment_id);
  const defaultValue = isPinned ? KEEP_DEPLOYMENT : LATEST_DEPLOYMENT;

  return (
    <>
      <FormFieldSelect
        className="mt-4 min-w-xs flex-auto basis-[calc(50%-var(--spacing)*2)] [&_button>*]:max-w-full"
        label="Deployment"
        placeholder={
          deployments.length > 0
            ? 'Select a deployment'
            : 'No deployments available'
        }
        defaultValue={defaultValue}
        key={`${defaultValue}-${primary?.deployment.id}`}
        name="deployment"
        required
      >
        {invocation &&
          deployments
            .filter((option) => isPinned || option.isPrimary)
            .map((option) => (
              <DeploymentOptionItem
                key={option.deployment.id}
                option={option}
                showsRoutes={showsRoutes}
                value={
                  !isPinned
                    ? LATEST_DEPLOYMENT
                    : option.isCurrent
                      ? KEEP_DEPLOYMENT
                      : option.deployment.id
                }
              />
            ))}
      </FormFieldSelect>
      <input type="hidden" name="invocation-id" value={invocationId || ''} />
    </>
  );
}

export const ResumeInvocation = withConfirmation({
  queryParam: RESUME_INVOCATION_QUERY_PARAM,
  shouldShowSkipConfirmation: false,
  userPreferenceId: 'skip-resume-action-dialog',

  useMutation: useResumeInvocation,
  ToastCountDownMessage: ({ formData }) => {
    const id = String(formData.get('invocation-id'));
    return (
      <>
        Resuming{' '}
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
        Failed to resume{' '}
        <code className="font-semibold">
          {id.substring(0, 8)}…{id.slice(-5)}
        </code>
      </>
    );
  },
  getFormData: function (...args: string[]) {
    const [invocationId] = args;
    const formData = new FormData();
    formData.set('invocation-id', String(invocationId));
    return formData;
  },
  getQueryParamValue: (input) => {
    if (input instanceof URLSearchParams) {
      return input.get(RESUME_INVOCATION_QUERY_PARAM);
    } else {
      return input.get('invocation-id') as string;
    }
  },
  getUseMutationInput: (input) => {
    if (input instanceof URLSearchParams) {
      return input.get(RESUME_INVOCATION_QUERY_PARAM);
    } else {
      return input.get('invocation-id') as string;
    }
  },

  onSubmit: (mutate, event: FormEvent<HTMLFormElement> | FormData) => {
    if (event instanceof FormData) {
      return;
    }
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const invocationId = formData.get('invocation-id');
    const deployment = formData.get('deployment');
    const isKeep = deployment === KEEP_DEPLOYMENT;
    const isLatest = deployment === LATEST_DEPLOYMENT || !deployment;

    mutate({
      parameters: {
        path: { invocation_id: String(invocationId) },
        ...(!isKeep && {
          query: {
            deployment: isLatest ? 'Latest' : (String(deployment) as any),
          },
        }),
      },
    });
  },

  title: 'Resume Invocation',
  icon: IconName.Resume,
  description: (
    <p className="mt-2 text-sm text-muted">
      Select the deployment you'd like to run this invocation on, then resume
      execution.
    </p>
  ),
  submitText: 'Resume',
  formMethod: 'PATCH',
  formAction: (invocation_id) => `/invocations/${invocation_id}/resume`,

  Content: ResumeInvocationContent,

  onSuccess: (_data, _variables, _context, { searchParams }) => {
    const id = String(_variables.parameters?.path.invocation_id);
    showSuccessNotification(
      <>
        <code className="font-semibold">
          {id.substring(0, 8)}…{id.slice(-5)}
        </code>{' '}
        has been successfully resumed.
      </>,
    );
  },
});
