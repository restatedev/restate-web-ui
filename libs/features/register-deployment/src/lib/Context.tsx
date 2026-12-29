import { Form, useSearchParams } from 'react-router';
import {
  createContext,
  FormEvent,
  PropsWithChildren,
  useCallback,
  useContext,
  useEffect,
  useId,
  useReducer,
  useRef,
} from 'react';
import { ListData, useListData } from 'react-stately';
import * as adminApi from '@restate/data-access-admin-api-spec';
import { getEndpoint } from '@restate/data-access-admin-api-spec';
import { useDialog } from '@restate/ui-dialog';
import { showSuccessNotification } from '@restate/ui-notification';
import { RestateError } from '@restate/util-errors';
import {
  useListDeployments,
  useRegisterDeployment,
  useUpdateDeployment,
} from '@restate/data-access-admin-api-hooks';
import {
  TunnelMode,
  useRestateContext,
} from '@restate/features-restate-context';
import { useOnboarding } from '@restate/util-feature-flag';
import {
  addProtocol,
  FIX_HTTP_ACTION,
  getTargetType,
  isCloudRunEndpoint,
  parseTunnelEndpoint,
} from './utils';
import { UPDATE_DEPLOYMENT_QUERY } from './constant';

type NavigateToAdvancedAction = {
  type: 'NavigateToAdvancedAction';
};

type NavigateToConfirmAction = {
  type: 'NavigateToConfirmAction';
};

type NavigateToEndpointAction = {
  type: 'NavigateToEndpointAction';
};
type UpdateEndpointAction = {
  type: 'UpdateEndpointAction';
  payload: Pick<
    DeploymentRegistrationContextInterface,
    | 'endpoint'
    | 'isLambda'
    | 'isDuplicate'
    | 'duplicateDeploymentId'
    | 'isTunnel'
    | 'isCloudRun'
    | 'tunnelName'
    | 'tunnelMode'
  >;
};
type UpdateRoleArnAction = {
  type: 'UpdateRoleArnAction';
  payload: Pick<DeploymentRegistrationContextInterface, 'assumeRoleArn'>;
};
type UpdateAuthAction = {
  type: 'UpdateAuthAction';
  payload: Pick<DeploymentRegistrationContextInterface, 'googleAuth'>;
};
type UpdateUseHttp11Action = {
  type: 'UpdateUseHttp11Action';
  payload: Pick<DeploymentRegistrationContextInterface, 'useHttp11'>;
};
type UpdateServicesActions = {
  type: 'UpdateServicesActions';
  payload: Pick<
    DeploymentRegistrationContextInterface,
    | 'services'
    | 'sdk_version'
    | 'min_protocol_version'
    | 'max_protocol_version'
    | 'dryRunDeploymentId'
  >;
};
type UpdateShouldForce = {
  type: 'UpdateShouldForce';
  payload: Pick<DeploymentRegistrationContextInterface, 'shouldForce'>;
};
type UpdateShouldAllowBreaking = {
  type: 'UpdateShouldAllowBreaking';
  payload: Pick<
    DeploymentRegistrationContextInterface,
    'shouldAllowBreakingChange'
  >;
};

type Action =
  | NavigateToAdvancedAction
  | NavigateToConfirmAction
  | NavigateToEndpointAction
  | UpdateEndpointAction
  | UpdateRoleArnAction
  | UpdateAuthAction
  | UpdateUseHttp11Action
  | UpdateServicesActions
  | UpdateShouldForce
  | UpdateShouldAllowBreaking;

export interface GoogleAuth {
  audience?: string;
  impersonateServiceAccount?: string;
}

interface DeploymentRegistrationContextInterface {
  endpoint?: string;
  tunnelName: string;
  tunnelMode: TunnelMode;
  stage: 'endpoint' | 'advanced' | 'confirm';
  assumeRoleArn?: string;
  googleAuth?: GoogleAuth;
  useHttp11?: boolean;
  isLambda: boolean;
  isTunnel: boolean;
  isCloudRun: boolean;
  formId?: string;
  additionalHeaders?: ListData<{
    key: string;
    value: string;
    index: number;
  }>;
  metadata?: ListData<{
    key: string;
    value: string;
    index: number;
  }>;
  isPending?: boolean;
  isDuplicate?: boolean;
  duplicateDeploymentId?: string;
  dryRunDeploymentId?: string;
  shouldForce?: boolean;
  shouldAllowBreakingChange?: boolean;
  services?: adminApi.components['schemas']['ServiceMetadata'][];
  min_protocol_version?: adminApi.components['schemas']['DeploymentResponse']['min_protocol_version'];
  max_protocol_version?: adminApi.components['schemas']['DeploymentResponse']['max_protocol_version'];
  sdk_version?: adminApi.components['schemas']['DeploymentResponse']['sdk_version'];
  goToEndpoint?: VoidFunction;
  goToAdvanced?: VoidFunction;
  goToConfirm?: VoidFunction;
  updateEndpoint?: (value: UpdateEndpointAction['payload']) => void;
  register?: (isDryRun: boolean) => void;
  updateAssumeRoleArn?: (value: string) => void;
  updateGoogleAuth?: (value?: GoogleAuth) => void;
  updateUseHttp11Arn?: (value: boolean) => void;
  updateShouldForce?: (value: boolean) => void;
  updateShouldAllowBreakingChange?: (value: boolean) => void;
  error: RestateError | Error | null | undefined;
  mode: 'update' | 'register';
}

type State = Pick<
  DeploymentRegistrationContextInterface,
  | 'endpoint'
  | 'isLambda'
  | 'tunnelName'
  | 'tunnelMode'
  | 'isTunnel'
  | 'isCloudRun'
  | 'stage'
  | 'services'
  | 'assumeRoleArn'
  | 'googleAuth'
  | 'useHttp11'
  | 'shouldForce'
  | 'isDuplicate'
  | 'duplicateDeploymentId'
  | 'dryRunDeploymentId'
  | 'shouldAllowBreakingChange'
  | 'mode'
>;

function reducer(state: State, action: Action): State {
  switch (action.type) {
    case 'NavigateToAdvancedAction':
      return { ...state, stage: 'advanced' };
    case 'NavigateToConfirmAction':
      return { ...state, stage: 'confirm' };
    case 'NavigateToEndpointAction':
      return { ...state, stage: 'endpoint' };
    case 'UpdateEndpointAction':
      return {
        ...state,
        ...action.payload,
        // `auth` only applies to Cloud Run; drop it when switching away.
        ...(action.payload.isCloudRun ? {} : { googleAuth: undefined }),
        ...(state.mode === 'register' && {
          shouldForce: false,
          shouldAllowBreakingChange: false,
        }),
      };
    case 'UpdateRoleArnAction':
      return { ...state, assumeRoleArn: action.payload.assumeRoleArn };
    case 'UpdateAuthAction':
      return { ...state, googleAuth: action.payload.googleAuth };
    case 'UpdateUseHttp11Action':
      return { ...state, useHttp11: action.payload.useHttp11 };
    case 'UpdateServicesActions':
      return { ...state, ...action.payload };
    case 'UpdateShouldForce':
      return { ...state, shouldForce: action.payload.shouldForce };
    case 'UpdateShouldAllowBreaking':
      return {
        ...state,
        shouldAllowBreakingChange: action.payload.shouldAllowBreakingChange,
      };

    default:
      return state;
  }
}

const initialState: (args: {
  endpoint?: string;
  deployments?: adminApi.Deployment[];
  mode: 'update' | 'register';
  assumeRoleArn?: string;
  useHttp11?: boolean;
  isTunnelEnabled?: boolean;
}) => DeploymentRegistrationContextInterface = (args) => {
  const parsedTunnel = parseTunnelEndpoint(args?.endpoint);
  const tunnelEndpoint = args?.isTunnelEnabled ? parsedTunnel : undefined;
  const endpoint = parsedTunnel && !tunnelEndpoint ? undefined : args?.endpoint;
  const isTunnel = Boolean(tunnelEndpoint);
  const isLambda = endpoint?.startsWith('arn:');
  const isEndpointValid =
    (!isLambda && !isTunnel && endpoint && endpoint !== 'true') ||
    isLambda ||
    isTunnel;
  const resolvedEndpoint = isTunnel
    ? ''
    : isLambda
      ? String(endpoint)
      : addProtocol(String(endpoint));
  const duplicate = endpoint
    ? args?.deployments?.find(
        (deployment) =>
          withoutTrailingSlash(getEndpoint(deployment)) ===
          withoutTrailingSlash(resolvedEndpoint),
      )
    : undefined;
  return {
    stage: 'endpoint',
    isLambda: false,
    isTunnel: false,
    isCloudRun: false,
    error: null,
    endpoint: '',
    tunnelName: '',
    tunnelMode: 'in-process',
    mode: args?.mode,
    ...(isEndpointValid && {
      endpoint: resolvedEndpoint,
      isLambda,
      isDuplicate: Boolean(duplicate),
      duplicateDeploymentId: duplicate?.id,
      isTunnel,
      isCloudRun:
        !isLambda && !isTunnel && isCloudRunEndpoint(resolvedEndpoint),
      tunnelName: tunnelEndpoint?.tunnelName ?? '',
      tunnelMode: tunnelEndpoint?.tunnelMode ?? 'standalone',
    }),
    assumeRoleArn: args?.assumeRoleArn,
    useHttp11: args?.useHttp11,
  };
};
const DeploymentRegistrationContext =
  createContext<DeploymentRegistrationContextInterface>(
    initialState({ mode: 'register' }),
  );

function withoutTrailingSlash(url?: string) {
  return url?.endsWith('/') ? url.slice(0, -1) : url;
}

function toAuthBody(googleAuth?: GoogleAuth) {
  if (!googleAuth) {
    return undefined;
  }
  return {
    GoogleIdToken: {
      ...(googleAuth.audience ? { audience: googleAuth.audience } : {}),
      ...(googleAuth.impersonateServiceAccount
        ? { impersonate_service_account: googleAuth.impersonateServiceAccount }
        : {}),
    },
  };
}

export function DeploymentRegistrationState({
  children,
  initialEndpoint,
  mode,
  additionalHeaders: initialAdditionalHeaders,
  initialAssumeRoleArn,
  initialUseHttp11,
}: PropsWithChildren<{
  initialEndpoint?: string;
  initialAssumeRoleArn?: string;
  initialUseHttp11?: boolean;
  mode: 'update' | 'register';
  additionalHeaders?: Record<string, string>;
}>) {
  const id = useId();
  const { tunnel, isGoogleIdTokenAuthAvailable } = useRestateContext();
  const formRef = useRef<HTMLFormElement>(null);
  const isResettingRef = useRef(false);
  useEffect(() => {
    isResettingRef.current = false;
  });
  const { data: listDeployments } = useListDeployments();
  const [searchParams] = useSearchParams();
  const [state, dispatch] = useReducer(
    reducer,
    {
      deployments: Array.from(listDeployments?.deployments.values() ?? []),
      endpoint: initialEndpoint,
      mode,
      assumeRoleArn: initialAssumeRoleArn,
      useHttp11: initialUseHttp11,
      isTunnelEnabled: tunnel?.isEnabled,
    },
    initialState,
  );

  const additionalHeaders = useListData<{
    key: string;
    value: string;
    index: number;
  }>({
    initialItems: [
      ...Object.entries(initialAdditionalHeaders ?? {}).map(
        ([key, value], index) => ({ key, value, index }),
      ),
      {
        key: '',
        value: '',
        index: Object.keys(initialAdditionalHeaders ?? {}).length,
      },
    ],
    getKey: (item) => item.index,
  });

  const metadataList = useListData<{
    key: string;
    value: string;
    index: number;
  }>({
    initialItems: [{ key: '', value: '', index: 0 }],
    getKey: (item) => item.index,
  });
  const { close } = useDialog();
  const goToAdvanced = useCallback(() => {
    dispatch({ type: 'NavigateToAdvancedAction' });
  }, []);
  const goToEndpoint = useCallback(() => {
    dispatch({ type: 'NavigateToEndpointAction' });
  }, []);
  const goToConfirm = useCallback(() => {
    dispatch({ type: 'NavigateToConfirmAction' });
  }, []);

  const updateServices = useCallback(
    ({
      services,
      min_protocol_version,
      max_protocol_version,
      sdk_version,
      dryRunDeploymentId,
    }: Pick<
      DeploymentRegistrationContextInterface,
      | 'services'
      | 'sdk_version'
      | 'min_protocol_version'
      | 'max_protocol_version'
      | 'dryRunDeploymentId'
    >) => {
      dispatch({
        type: 'UpdateServicesActions',
        payload: {
          services,
          min_protocol_version,
          max_protocol_version,
          sdk_version,
          dryRunDeploymentId,
        },
      });
    },
    [],
  );
  const updateShouldForce = useCallback(
    (shouldForce: DeploymentRegistrationContextInterface['shouldForce']) => {
      dispatch({ type: 'UpdateShouldForce', payload: { shouldForce } });
    },
    [],
  );
  const updateShouldAllowBreakingChange = useCallback(
    (
      shouldAllowBreakingChange: DeploymentRegistrationContextInterface['shouldAllowBreakingChange'],
    ) => {
      dispatch({
        type: 'UpdateShouldAllowBreaking',
        payload: { shouldAllowBreakingChange },
      });
    },
    [],
  );

  const retryWithHttp1 =
    state.stage !== 'confirm' &&
    !state.useHttp11 &&
    !state.isTunnel &&
    !tunnel?.fromHttp(state.endpoint);
  const register = useRegisterDeployment({
    retryWithHttp1,
    onSuccess(data, variables) {
      updateServices({
        services: data?.services,
        max_protocol_version: data?.max_protocol_version,
        min_protocol_version: data?.min_protocol_version,
        sdk_version: data?.sdk_version,
        dryRunDeploymentId: data?.id,
      });

      if (state.stage === 'confirm') {
        close?.();
        const isStaged =
          variables?.body && 'latest' in variables.body
            ? variables.body.latest === false
            : false;
        showSuccessNotification(
          <>
            <code className="wrap-anywhere">
              {data?.version_id ?? data?.id}
            </code>{' '}
            has been successfully registered.
            {isStaged ? " It's staged." : ''}
          </>,
        );
      } else {
        goToConfirm();
      }
    },
  });
  const update = useUpdateDeployment(
    searchParams.get(UPDATE_DEPLOYMENT_QUERY) || '',
    {
      retryWithHttp1,
      onSuccess(data) {
        updateServices({
          services: data?.services,
          max_protocol_version: data?.max_protocol_version,
          min_protocol_version: data?.min_protocol_version,
          sdk_version: data?.sdk_version,
        });

        if (state.stage === 'confirm') {
          close?.();
          showSuccessNotification(
            <>
              <code>{data?.id}</code> has been successfully updated.
            </>,
          );
        } else {
          goToConfirm();
        }
      },
    },
  );

  const isUpdate = mode === 'update';
  const isPending = isUpdate ? update.isPending : register.isPending;
  const error = isUpdate ? update.error : register.error;
  const reset = isUpdate ? update.reset : register.reset;

  const toHttp = tunnel?.toHttp;
  const updateEndpoint = useCallback(
    (value: UpdateEndpointAction['payload']) => {
      if (isResettingRef.current) {
        return;
      }
      reset();
      let resolvedEndpoint = value.endpoint;
      if (value.isTunnel && value.tunnelName) {
        try {
          resolvedEndpoint = toHttp?.(
            value.tunnelName,
            value.endpoint,
            value.tunnelMode,
          );
          // eslint-disable-next-line @typescript-eslint/no-unused-vars
        } catch (error) {
          /* empty */
        }
      }
      if (!value.isLambda && !value.isTunnel && value.endpoint) {
        resolvedEndpoint = addProtocol(value.endpoint);
      }
      if (
        mode === 'register' &&
        (state.isLambda !== value.isLambda || state.isTunnel !== value.isTunnel)
      ) {
        isResettingRef.current = true;
        formRef.current?.reset();
      }
      const duplicate = Array.from(
        listDeployments?.deployments.values() ?? [],
      ).find(
        (deployment) =>
          withoutTrailingSlash(getEndpoint(deployment)) ===
          withoutTrailingSlash(resolvedEndpoint),
      );

      // Cloud Run is an HTTP deployment; auto-upgrade when the URL is a
      // `*.run.app` host, otherwise keep whatever the caller signalled (so a
      // custom domain in front of Cloud Run stays Cloud Run).
      const isCloudRun =
        !value.isLambda &&
        !value.isTunnel &&
        (Boolean(value.isCloudRun) || isCloudRunEndpoint(resolvedEndpoint));

      dispatch({
        type: 'UpdateEndpointAction',
        payload: {
          isTunnel: value.isTunnel,
          isLambda: value.isLambda,
          isCloudRun,
          endpoint: value.endpoint,
          isDuplicate: Boolean(duplicate),
          duplicateDeploymentId: duplicate?.id,
          tunnelName: value.tunnelName,
          tunnelMode: value.tunnelMode,
        },
      });
    },
    [
      reset,
      state.isLambda,
      state.isTunnel,
      listDeployments?.deployments,
      toHttp,
    ],
  );
  const updateAssumeRoleArn = useCallback(
    (assumeRoleArn: string) => {
      reset();
      dispatch({ type: 'UpdateRoleArnAction', payload: { assumeRoleArn } });
    },
    [reset],
  );
  const updateGoogleAuth = useCallback(
    (googleAuth?: GoogleAuth) => {
      reset();
      dispatch({ type: 'UpdateAuthAction', payload: { googleAuth } });
    },
    [reset],
  );
  const updateUseHttp11Arn = useCallback(
    (useHttp11: boolean) => {
      reset();
      dispatch({ type: 'UpdateUseHttp11Action', payload: { useHttp11 } });
    },
    [reset],
  );

  const submitHandler = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const submitter = (event.nativeEvent as SubmitEvent)
      .submitter as HTMLButtonElement;
    const action = submitter.value;
    const {
      endpoint = '',
      isLambda,
      assumeRoleArn,
      googleAuth,
      useHttp11,
      shouldForce,
      isTunnel,
      tunnelName,
      tunnelMode,
      shouldAllowBreakingChange,
    } = state;
    const auth = isGoogleIdTokenAuthAvailable
      ? toAuthBody(googleAuth)
      : undefined;

    const formData = new FormData(event.currentTarget);
    const versionId = String(formData.get('version_id') ?? '').trim();
    const versionFields =
      state.stage === 'confirm' && formData.has('version_id')
        ? {
            ...(versionId ? { version_id: versionId } : {}),
            latest: formData.get('latest') === 'true',
          }
        : {};

    if (action === FIX_HTTP_ACTION) {
      updateUseHttp11Arn(true);
    }
    if (action === 'advanced') {
      goToAdvanced();
      return;
    }

    const additional_headers: Record<string, string> =
      additionalHeaders.items.reduce((result, { key, value }) => {
        if (typeof key === 'string' && typeof value === 'string' && key) {
          return { ...result, [key]: value };
        }
        return result;
      }, {});

    const metadata: Record<string, string> = metadataList.items.reduce(
      (result, { key, value }) => {
        if (typeof key === 'string' && typeof value === 'string' && key) {
          return { ...result, [key]: value };
        }
        return result;
      },
      {},
    );
    if (mode === 'update') {
      update.mutate({
        body: {
          ...(isLambda
            ? {
                // arn: endpoint,
                assume_role_arn: assumeRoleArn,
              }
            : isTunnel
              ? {
                  // uri: tunnel
                  //   ? String(tunnel.toHttp(tunnelName, endpoint))
                  //   : endpoint,
                  use_http_11: false,
                }
              : {
                  // uri: addProtocol(endpoint),
                  use_http_11: Boolean(useHttp11) || action === FIX_HTTP_ACTION,
                }),
          // overwrite: Boolean(shouldForce),
          dry_run: action === 'dryRun' || action === FIX_HTTP_ACTION,
          additional_headers,
        },
      });
    } else {
      register.mutate({
        body: {
          ...(isLambda
            ? { arn: endpoint, assume_role_arn: assumeRoleArn }
            : isTunnel
              ? {
                  uri: tunnel
                    ? String(
                        tunnel.toHttp(
                          tunnelName,
                          endpoint || undefined,
                          tunnelMode,
                        ),
                      )
                    : endpoint,
                  use_http_11: false,
                }
              : {
                  uri: addProtocol(endpoint),
                  use_http_11: Boolean(useHttp11) || action === FIX_HTTP_ACTION,
                  ...(auth ? { auth } : {}),
                }),
          force: Boolean(shouldForce),
          dry_run: action === 'dryRun' || action === FIX_HTTP_ACTION,
          additional_headers,
          breaking: Boolean(shouldAllowBreakingChange),
          metadata,
          ...versionFields,
        },
      });
    }
  };

  return (
    <DeploymentRegistrationContext.Provider
      value={{
        ...state,
        goToAdvanced,
        goToConfirm,
        goToEndpoint,
        updateEndpoint,
        formId: id,
        additionalHeaders,
        updateAssumeRoleArn,
        updateGoogleAuth,
        updateUseHttp11Arn,
        updateShouldForce,
        updateShouldAllowBreakingChange,
        error,
        isPending,
        metadata: metadataList,
      }}
    >
      <Form
        id={id}
        method={isUpdate ? 'patch' : 'post'}
        action={
          isUpdate
            ? `/deployments/${searchParams.get(UPDATE_DEPLOYMENT_QUERY)}`
            : '/deployments'
        }
        ref={formRef}
        onSubmit={submitHandler}
      >
        {children}
      </Form>
    </DeploymentRegistrationContext.Provider>
  );
}

export function useRegisterDeploymentContext() {
  const {
    stage,
    endpoint,
    isLambda,
    goToAdvanced,
    goToConfirm,
    goToEndpoint,
    updateEndpoint,
    formId,
    additionalHeaders,
    services,
    updateAssumeRoleArn,
    updateGoogleAuth,
    updateUseHttp11Arn,
    updateShouldForce,
    updateShouldAllowBreakingChange,
    shouldAllowBreakingChange,
    shouldForce,
    useHttp11,
    assumeRoleArn,
    googleAuth,
    error,
    isPending,
    isDuplicate,
    duplicateDeploymentId,
    dryRunDeploymentId,
    max_protocol_version,
    min_protocol_version,
    sdk_version,
    isTunnel,
    isCloudRun,
    tunnelName,
    tunnelMode,
    metadata,
    mode,
  } = useContext(DeploymentRegistrationContext);
  const isEndpoint = stage === 'endpoint';
  const isAdvanced = stage === 'advanced';
  const isConfirm = stage === 'confirm';

  const isOnboarding = useOnboarding();

  const hasAdditionalHeaders = Boolean(
    additionalHeaders &&
    additionalHeaders.items &&
    additionalHeaders.items.some(({ key, value }) => key && value),
  );
  const hasMetadata = Boolean(
    metadata &&
    metadata.items &&
    metadata.items.some(({ key, value }) => key && value),
  );
  const canSkipAdvanced =
    isOnboarding ||
    mode === 'update' ||
    (!hasAdditionalHeaders && !useHttp11 && !hasMetadata);

  const isHttp1Error =
    error instanceof RestateError && error.restateCode === 'META0014';
  const isBreakingChangeError =
    error instanceof RestateError && error.restateCode === 'META0006';
  const isVersionIdError =
    error instanceof RestateError &&
    (error.restateCode === 'META0018' || error.restateCode === 'META0019');
  const isInProcessTunnel = isTunnel && tunnelMode === 'in-process';
  const isServiceNotConnectedError =
    error instanceof RestateError &&
    error.restateCode === 'META0003' &&
    isInProcessTunnel &&
    Boolean(tunnelName);

  return {
    isAdvanced,
    isEndpoint,
    isConfirm,
    isLambda,
    isDuplicate,
    duplicateDeploymentId,
    dryRunDeploymentId,
    endpoint,
    goToAdvanced,
    goToConfirm,
    goToEndpoint,
    updateEndpoint,
    isPending,
    formId,
    additionalHeaders,
    metadata,
    services,
    max_protocol_version,
    min_protocol_version,
    sdk_version,
    updateAssumeRoleArn,
    updateGoogleAuth,
    updateUseHttp11Arn,
    updateShouldForce,
    shouldForce,
    useHttp11,
    assumeRoleArn,
    googleAuth,
    error,
    canSkipAdvanced,
    isTunnel,
    isCloudRun,
    tunnelName,
    tunnelMode,
    isInProcessTunnel,
    isOnboarding,
    targetType: getTargetType(endpoint, tunnelName),
    isHttp1Error,
    isBreakingChangeError,
    isVersionIdError,
    isServiceNotConnectedError,
    updateShouldAllowBreakingChange,
    shouldAllowBreakingChange,
    isUpdate: mode === 'update',
    isRegister: mode === 'register',
  };
}
