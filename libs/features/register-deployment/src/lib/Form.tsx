import { FormFieldInput, FormFieldLabel } from '@restate/ui-form-field';
import { Icon, IconName } from '@restate/ui-icons';
import {
  ComponentProps,
  KeyboardEvent,
  PropsWithChildren,
  ReactNode,
} from 'react';
import { Radio } from 'react-aria-components';
import { RadioGroup } from '@restate/ui-radio-group';
import {
  DeploymentProtocolCheck,
  DeploymentTagResult,
  RegisterDeploymentResults,
} from './Results';
import { Callout } from '@restate/ui-callout';
import { AdditionalHeaders } from './AdditionalHeaders';
import { UseHTTP11 } from './UseHTTP11';
import { AssumeARNRole } from './AssumeARNRole';
import { Authentication } from './Authentication';
import { useRegisterDeploymentContext } from './Context';
import {
  InlineTooltip,
  Tooltip,
  TooltipContent,
  RadioTooltipTrigger,
} from '@restate/ui-tooltip';
import { ServiceDeploymentExplainer } from '@restate/features-explainers';
import { useRestateContext } from '@restate/features-restate-context';
import { tv } from '@restate/util-styles';
import { FocusScope, useFocusManager } from 'react-aria';
import { addProtocol, parseTunnelEndpoint } from './utils';
import { Helper } from './Helper';
import { OverrideWarning } from './OverrideWarnning';
import { OverrideBreaking } from './OverrideBreaking';
import { Metadata } from './Metadata';
import { Link } from '@restate/ui-link';
import { DialogTitle } from '@restate/ui-dialog';
import {
  DEPLOYMENT_TAG_DESCRIPTION,
  DEPLOYMENT_TAG_HEADER,
  isValidDeploymentTag,
} from '@restate/features-deployment';

const customRadioStyles = tv({
  base: 'group relative flex cursor-default justify-center rounded-lg border bg-clip-padding shadow-none outline-hidden',
  variants: {
    isFocusVisible: {
      true: 'ring-2 ring-focus ring-offset-1 ring-offset-surface/80',
    },
    isSelected: {
      true: 'z-10 scale-105 border text-primary shadow-xs',
      false: 'border-transparent text-muted',
    },
    isPressed: { true: '', false: '' },
    isDisabled: {
      true: 'opacity-50',
    },
  },
  compoundVariants: [
    { isSelected: true, isPressed: true, className: 'bg-subtle' },
    { isSelected: true, isPressed: false, className: 'bg-surface' },
    { isSelected: false, isPressed: true, className: 'bg-muted' },
    { isSelected: false, isPressed: false, className: 'bg-surface/50' },
  ],
});

function CustomRadio({
  value,
  children,
  className,
  ...props
}: PropsWithChildren<
  {
    value: string;
    className?: string;
  } & Pick<ComponentProps<typeof Radio>, 'aria-label'>
>) {
  return (
    <Radio
      {...props}
      value={value}
      className={({ isFocusVisible, isSelected, isPressed, isDisabled }) =>
        customRadioStyles({
          isFocusVisible,
          isSelected,
          isPressed,
          isDisabled,
          className,
        })
      }
    >
      {children}
    </Radio>
  );
}

function Container({
  title,
  description,
  children,
}: PropsWithChildren<{
  title: ReactNode;
  description?: ReactNode;
}>) {
  return (
    <div className="flex flex-col gap-2">
      <DialogTitle>{title}</DialogTitle>
      {description ? (
        <p className="text-sm text-muted">{description}</p>
      ) : (
        <div className="mt-2" />
      )}
      <div className="flex flex-col gap-4">{children}</div>
    </div>
  );
}

export function RegistrationForm() {
  const { isEndpoint, isAdvanced, isConfirm, endpoint } =
    useRegisterDeploymentContext();
  const { tunnel, OnboardingGuide } = useRestateContext();

  return (
    <>
      {isEndpoint && (
        <Container
          title={
            <>
              Register{' '}
              <ServiceDeploymentExplainer className="decoration-subtle">
                service deployment
              </ServiceDeploymentExplainer>
            </>
          }
          description={
            tunnel?.isEnabled
              ? "Please provide your service's HTTP endpoint, Lambda function version ARN, or the deployment name of a connected service."
              : "Please provide your service's HTTP endpoint or Lambda function version ARN."
          }
        >
          <EndpointForm />
        </Container>
      )}
      {isAdvanced && (
        <Container title="Advanced configurations">
          <AdvancedForm />
        </Container>
      )}
      {isConfirm && (
        <Container
          title="Services"
          description="Please confirm the list of registered services in this deployment."
        >
          <DeploymentTagResult />
          <DeploymentProtocolCheck />
          <RegisterDeploymentResults />
        </Container>
      )}
      {OnboardingGuide && (
        <OnboardingGuide
          endpoint={endpoint}
          stage={
            isConfirm
              ? 'register-deployment-confirm'
              : 'register-deployment-endpoint'
          }
        />
      )}
    </>
  );
}

export function UpdateForm() {
  const { isEndpoint, isConfirm, isLambda } = useRegisterDeploymentContext();

  return (
    <>
      {isEndpoint && (
        <Container
          title={
            <>
              Update{' '}
              <ServiceDeploymentExplainer className="decoration-subtle">
                service deployment
              </ServiceDeploymentExplainer>
            </>
          }
          description={'Modify the configuration for this deployment. '}
        >
          <Callout
            intent="warning"
            title="Service definitions are not updated"
            className="mt-2"
          >
            This only updates the configuration. To apply code changes or add
            new handlers, you must re-register the deployment.{' '}
            <Link
              href="https://docs.restate.dev/services/versioning#deploying-new-service-versions"
              target="_blank"
              rel="noopener noreferrer"
              intent="warning"
            >
              Learn more.
            </Link>
          </Callout>
          {/* <EndpointForm /> */}
          <div className="mt-2" />
          <AdditionalHeaders />
          {isLambda && <AssumeARNRole className="" />}

          {/* <div className="mt-2">
            <div className="relative mb-2 rounded-xl border border-warning bg-warning-subtle [&_.error]:absolute [&_.error]:bottom-[-1.5em]">
              <div className="rounded-t-xl bg-surface/60 p-3">
                <FormFieldCheckbox
                  name="force"
                  className="[--checkbox-bg:var(--background-color-surface)] [&_label]:before:absolute [&_label]:before:inset-0 [&_label]:before:content-['']"
                  value="true"
                  checked={shouldForce}
                  onChange={updateShouldForce}
                  autoFocus
                >
                  <div className="flex items-center gap-1 text-0.5xs font-medium text-warning">
                    Overwrite existing services
                  </div>
                </FormFieldCheckbox>
              </div>
              <div className="border-t border-warning" />
              <p className="flex gap-2 p-3 text-0.5xs font-medium text-warning">
                <Icon
                  className="mb-1 inline-block h-5 w-5 shrink-0 fill-warning text-on-warning"
                  name={IconName.TriangleAlert}
                />

                <span className="text-0.5xs font-normal text-warning-subtle">
                  <span className="font-semibold">Caution: </span>This will
                  replace your current service and handler definitions with
                  whatever is currently exposed at this deployment. This may
                  cause{' '}
                  <strong className="font-medium">breaking changes</strong>.
                </span>
              </p>
            </div>
          </div> */}
        </Container>
      )}
      {isConfirm && (
        <Container
          title="Services"
          description="Please confirm the list of services in this deployment."
        >
          <DeploymentProtocolCheck />
          <RegisterDeploymentResults />
        </Container>
      )}
    </>
  );
}

const inputStyles = tv({
  base: 'flex-auto basis-full transition-all [&_.error]:absolute [&_.error]:pt-2 [&_input]:border-transparent! [&_input]:bg-transparent! [&_input]:shadow-none! [&_input]:ring-transparent! [&_input]:outline-none!',
});
const endpointStyles = tv({
  extend: inputStyles,
  variants: {
    isHidden: {
      false: 'flex-auto basis-full',
      true: 'w-0 min-w-0 grow-0 basis-0',
    },
  },
  defaultVariants: {
    isHidden: false,
  },
});
const tunnelNameStyles = tv({
  extend: inputStyles,
  base: '[&_.error]:max-w-[25ch]',
  variants: {
    isTunnel: {
      true: 'w-auto min-w-0 flex-1 basis-[25ch]',
      false: 'w-0 min-w-0 grow-0 basis-0',
    },
  },
});

export const CLI_TUNNEL_REGEX = /:\d+$/;

function EndpointForm() {
  const {
    tunnelName,
    tunnelMode,
    isTunnel,
    isInProcessTunnel,
    isCloudRun,
    isLambda,
    updateEndpoint,
    endpoint,
    isPending,
    isRegister,
    isOnboarding,
    isUpdate,
  } = useRegisterDeploymentContext();
  const { tunnel } = useRestateContext();

  const focusManager = useFocusManager();
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const input = e.target instanceof HTMLInputElement ? e.target : undefined;

    const atLeft =
      input && input.selectionStart === 0 && input.selectionEnd === 0;

    const atRight =
      input &&
      input.selectionStart === input.value.length &&
      input.selectionEnd === input.value.length;

    switch (e.key) {
      case 'ArrowRight':
        if (atRight && input.name !== 'endpoint') {
          focusManager?.focusNext({ wrap: true });
        }
        break;
      case 'ArrowLeft':
        if (atLeft && input.name !== 'tunnel-name') {
          focusManager?.focusPrevious({ wrap: true });
        }
        break;
    }
  };

  const isCliTunnel = Boolean(
    isTunnel && !isInProcessTunnel && tunnelName?.match(CLI_TUNNEL_REGEX),
  );
  const isDestinationHidden = isInProcessTunnel || isCliTunnel;

  return (
    <>
      <div className="mt-2 flex flex-col gap-0 pb-1">
        <FormFieldLabel className="mb-0 pl-0.5">
          {isLambda ? (
            'Lambda ARN'
          ) : isTunnel && tunnel?.isEnabled ? (
            isInProcessTunnel ? (
              <InlineTooltip
                title="Connected service"
                variant="indicator-button"
                description="A connected service opens an outbound connection to Restate Cloud itself: restate.connect({ services, name }) with a connect key announces it under this deployment name. No port to expose, nothing else to run."
                learnMoreHref="https://docs.restate.dev/cloud/connecting-services"
              >
                Connected service
              </InlineTooltip>
            ) : (
              <InlineTooltip
                title="Tunnel"
                variant="indicator-button"
                description="A tunnel client runs alongside your service (for example, in your VPC or Kubernetes cluster) and forwards traffic from Restate Cloud to the destination address, so the service stays private."
                learnMoreHref="https://docs.restate.dev/cloud/connecting-services#3-run-the-tunnel"
              >
                Tunnel
              </InlineTooltip>
            )
          ) : isCloudRun ? (
            'Google Cloud Run'
          ) : (
            'HTTP endpoint'
          )}
        </FormFieldLabel>
        <div
          onKeyDownCapture={onKeyDown}
          className="relative my-2 flex rounded-lg border border-inset bg-inset px-0.5 text-sm text-primary shadow-[inset_0_1px_2px_0px_var(--box-shadow-color-inset)] outline-2 outline-offset-2 outline-transparent has-[input[data-focused=true2]]:outline-focus has-[input[data-focused=true]]:[box-shadow:inset_0_1px_2px_0px_var(--box-shadow-color-inset)] has-[input[data-focused=true]]:outline-focus"
        >
          <FocusScope>
            <FormFieldInput
              className={tunnelNameStyles({ isTunnel })}
              placeholder="Deployment name"
              required={isTunnel}
              autoFocus={isTunnel && !isOnboarding}
              value={tunnelName}
              name="tunnel-name"
              disabled={isPending}
              onChange={(value) => {
                updateEndpoint?.({
                  isLambda: false,
                  isCloudRun: false,
                  tunnelName: value,
                  isTunnel: isTunnel,
                  tunnelMode,
                  endpoint,
                });
              }}
            />
            {isTunnel && !isDestinationHidden && (
              <div className="-my-px h-full min-h-9 w-[2px] shrink-0 bg-surface" />
            )}
            <FormFieldInput
              autoFocus={!isTunnel && !isOnboarding}
              required={!isDestinationHidden && !isUpdate}
              autoComplete="url"
              value={endpoint}
              disabled={isPending}
              readonly={isOnboarding}
              {...(isLambda
                ? {
                    pattern:
                      '^arn:aws:lambda:[a-z0-9\\-]+:\\d+:function:[a-zA-Z0-9\\-_]+:.+$',
                  }
                : {
                    validate: (value) => {
                      try {
                        if (value) {
                          new URL(addProtocol(value));
                          return null;
                        } else {
                          return null;
                        }
                      } catch (error) {
                        return 'Please enter a URL.';
                      }
                    },
                  })}
              name="endpoint"
              className={endpointStyles({ isHidden: isDestinationHidden })}
              placeholder={
                isLambda
                  ? 'arn:aws:lambda:{region}:{account}:function:{function-name}:{version}'
                  : isTunnel
                    ? 'Destination:  http://localhost:9080'
                    : isCloudRun
                      ? 'https://my-service-abc-uc.a.run.app'
                      : 'http://localhost:9080'
              }
              onKeyDown={(e) => {
                if (e.key === 'Tab' && !isLambda && !isTunnel && !endpoint) {
                  updateEndpoint?.({
                    isLambda: false,
                    isTunnel: false,
                    isCloudRun: false,
                    endpoint: 'http://localhost:9080',
                    tunnelName: '',
                    tunnelMode,
                  });
                  e.preventDefault();
                }
              }}
              onChange={(value) => {
                const prefill = tunnel?.isEnabled
                  ? parseTunnelEndpoint(value)
                  : undefined;
                if (prefill) {
                  updateEndpoint?.({
                    isLambda: false,
                    isTunnel: true,
                    isCloudRun: false,
                    endpoint:
                      prefill.tunnelMode === 'in-process' ? undefined : '',
                    tunnelName: prefill.tunnelName,
                    tunnelMode: prefill.tunnelMode,
                  });
                  focusManager?.focusPrevious({ wrap: true });
                  return;
                }
                updateEndpoint?.({
                  isLambda: value.startsWith('arn')
                    ? true
                    : value.startsWith('http')
                      ? false
                      : isLambda,
                  isTunnel: value.startsWith('arn') ? false : isTunnel,
                  isCloudRun,
                  endpoint: value,
                  tunnelName,
                  tunnelMode,
                });
              }}
            />
          </FocusScope>
          <div className="shrink-0 py-0.5 [&_.active]:rounded-[0.35rem] [&_.active]:px-2 [&_button]:rounded-[0.35rem] [&_button]:px-2 [&_ul]:rounded-[0.35rem] [&_ul]:bg-tint-subtle">
            <RadioGroup
              value={
                isLambda
                  ? 'lambda'
                  : isTunnel && tunnel?.isEnabled
                    ? isInProcessTunnel
                      ? 'connect'
                      : 'tunnel'
                    : isCloudRun
                      ? 'cloudrun'
                      : 'http'
              }
              name="name"
              required
              readonly={isOnboarding}
              className="bg-black2/[0.05] row-start-1 row-end-1 h-full flex-row justify-end gap-[2px] rounded-lg"
              onChange={(value) =>
                updateEndpoint?.({
                  isLambda: value === 'lambda',
                  isTunnel: value === 'tunnel' || value === 'connect',
                  isCloudRun: value === 'cloudrun',
                  endpoint: value === 'connect' ? undefined : '',
                  tunnelName: '',
                  tunnelMode: value === 'tunnel' ? 'standalone' : 'in-process',
                })
              }
              disabled={isPending}
            >
              <FormFieldLabel className="sr-only w-px">
                Endpoint type
              </FormFieldLabel>
              <Tooltip>
                <RadioTooltipTrigger>
                  <CustomRadio
                    value="http"
                    className="aspect-square items-center rounded-[0.4rem] p-1.5"
                    aria-label="HTTP endpoint"
                  >
                    <Icon name={IconName.Http} size="md" />
                  </CustomRadio>
                </RadioTooltipTrigger>
                <TooltipContent size="sm" offset={20}>
                  HTTP endpoint
                </TooltipContent>
              </Tooltip>
              <Tooltip>
                <RadioTooltipTrigger>
                  <CustomRadio
                    value="cloudrun"
                    className="aspect-square items-center rounded-[0.4rem] p-1.5"
                    aria-label="Google Cloud Run"
                  >
                    <Icon name={IconName.CloudRun} size="md" />
                  </CustomRadio>
                </RadioTooltipTrigger>
                <TooltipContent size="sm" offset={20}>
                  Google Cloud Run
                </TooltipContent>
              </Tooltip>
              <Tooltip>
                <RadioTooltipTrigger>
                  <CustomRadio
                    value="lambda"
                    className="aspect-square items-center rounded-[0.4rem] p-1.5"
                    aria-label="AWS Lambda"
                  >
                    <Icon name={IconName.Lambda} size="md" />
                  </CustomRadio>
                </RadioTooltipTrigger>
                <TooltipContent size="sm" offset={20}>
                  AWS Lambda
                </TooltipContent>
              </Tooltip>
              {tunnel?.isEnabled && (
                <>
                  <Tooltip>
                    <RadioTooltipTrigger>
                      <CustomRadio
                        value="connect"
                        className="aspect-square items-center rounded-[0.4rem] p-1.5"
                        aria-label="Connected service"
                      >
                        <Icon name={IconName.Connect} size="md" />
                      </CustomRadio>
                    </RadioTooltipTrigger>
                    <TooltipContent size="sm" offset={20}>
                      Connected service
                    </TooltipContent>
                  </Tooltip>
                  <Tooltip>
                    <RadioTooltipTrigger>
                      <CustomRadio
                        value="tunnel"
                        className="aspect-square items-center rounded-[0.4rem] p-1.5"
                        aria-label="Tunnel"
                      >
                        <Icon name={IconName.Tunnel} size="md" />
                      </CustomRadio>
                    </RadioTooltipTrigger>
                    <TooltipContent size="sm" offset={20}>
                      Tunnel
                    </TooltipContent>
                  </Tooltip>
                </>
              )}
            </RadioGroup>
          </div>
        </div>
      </div>
      {isLambda && <AssumeARNRole className="" />}
      {isCloudRun && <Authentication />}

      {isRegister && (
        <>
          <DeploymentTagField />
          <OverrideWarning />
          <OverrideBreaking />
          <Helper isLambda={isLambda} isTunnel={isTunnel} />
        </>
      )}
    </>
  );
}

function DeploymentTagField() {
  const { tag, updateTag, isPending } = useRegisterDeploymentContext();
  const { supportsDeploymentTags } = useRestateContext();

  if (!supportsDeploymentTags) {
    return null;
  }

  return (
    <div className="flex flex-col gap-1">
      <FormFieldInput
        label="Deployment tag"
        name="tag"
        placeholder="Optional, e.g. canary"
        value={tag ?? ''}
        disabled={isPending}
        onChange={(value) => updateTag?.(value)}
        validate={(value) =>
          value && !isValidDeploymentTag(value.trim())
            ? `Use ${DEPLOYMENT_TAG_DESCRIPTION}`
            : null
        }
      />
      <p className="pl-0.5 text-0.5xs text-muted">
        With a tag, only requests with the header{' '}
        <code>
          {DEPLOYMENT_TAG_HEADER}: {tag || '<tag>'}
        </code>{' '}
        start invocations on this deployment. Invocations without a tag keep
        going to the default deployment.
      </p>
    </div>
  );
}

function AdvancedForm() {
  const { isLambda } = useRegisterDeploymentContext();

  return (
    <div className="flex flex-col gap-6">
      {isLambda ? null : <UseHTTP11 />}
      <AdditionalHeaders />
      <Metadata />
      <OverrideWarning />
      <OverrideBreaking />
    </div>
  );
}
