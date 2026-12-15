import { useMemo } from 'react';
import { isOptionalUntypedBody } from '@restate/util-openapi';
import type {
  ContractHandler,
  ContractOperation,
  ContractParameter,
  HandlerMode,
  RestateServiceType,
  ServiceContract,
} from '@restate/util-openapi';
import { useApiKey, useRemembered } from './sessionState';
import { editorSchemas } from './request';
import { usePlaygroundFetcher } from './usePlaygroundFetcher';
import { useRunner } from './useRunner';
import {
  DEPLOYMENT_TAG_DESCRIPTION,
  isValidDeploymentTag,
} from '@restate/features-deployment';

export type DeploymentTagInput = {
  value: string;
  options: string[];
  onChange?: (value: string) => void;
};

export const DEPLOYMENT_TAG_FIELD = 'deploymentTag';

function isAdvancedParameter(parameter: ContractParameter) {
  return (
    !parameter.required &&
    parameter.role !== undefined &&
    parameter.role !== 'key'
  );
}

function isScopeParameter(parameter: ContractParameter) {
  return parameter.role === 'scope' || parameter.role === 'limitKey';
}

export function useOperationRun({
  service,
  contract,
  operation,
  ingressUrl,
  serviceType,
  draftName,
  handlerName,
  deploymentTag,
}: {
  service: string;
  contract: ServiceContract;
  operation: ContractOperation;
  ingressUrl: string;
  serviceType?: RestateServiceType;
  draftName: string;
  handlerName?: string;
  deploymentTag?: DeploymentTagInput;
}) {
  const fetcher = usePlaygroundFetcher(service, handlerName);
  const [apiKeyState, setApiKeyState] = useApiKey(ingressUrl);
  const apiKey = apiKeyState.isVisible ? apiKeyState.value : '';
  const tag = deploymentTag?.value.trim() ?? '';
  const deploymentTagError =
    tag && !isValidDeploymentTag(tag)
      ? `Use ${DEPLOYMENT_TAG_DESCRIPTION}`
      : undefined;
  const runner = useRunner({
    service,
    contract,
    operation,
    ingressUrl,
    fetcher,
    draftName,
    apiKey,
    deploymentTag: tag && !deploymentTagError ? tag : undefined,
  });
  const schemas = useMemo(
    () => editorSchemas(service, contract),
    [service, contract],
  );
  const body = operation.body;
  const advancedParameters = runner.parameters.filter(
    (parameter) =>
      isAdvancedParameter(parameter) && !isScopeParameter(parameter),
  );

  return {
    service,
    contract,
    serviceType,
    runner,
    operation,
    draftName,
    schemas,
    hasInput: Boolean(body),
    isInputOptional: isOptionalUntypedBody(operation),
    mainParameters: runner.parameters.filter(
      (parameter) =>
        !isAdvancedParameter(parameter) && !isScopeParameter(parameter),
    ),
    advancedParameters,
    scopeParameters: runner.parameters.filter(isScopeParameter),
    filledOptions:
      advancedParameters.filter(
        (parameter) => runner.parameterValue(parameter) !== '',
      ).length +
      (apiKey ? 1 : 0) +
      (tag ? 1 : 0),
    requiresApiKey: contract.security.bearer,
    apiKeyState,
    setApiKeyState,
    deploymentTag: deploymentTag && {
      ...deploymentTag,
      error: deploymentTagError,
    },
    submit: () =>
      runner.isSending
        ? []
        : deploymentTagError
          ? [{ field: DEPLOYMENT_TAG_FIELD, message: deploymentTagError }]
          : runner.submit(),
  };
}

export type OperationRun = ReturnType<typeof useOperationRun>;

export type BaseMode = 'send' | 'call' | 'attach' | 'output';

export function useHandlerRun({
  service,
  contract,
  handler,
  ingressUrl,
  serviceType,
  deploymentTag,
}: {
  service: string;
  contract: ServiceContract;
  handler: ContractHandler;
  ingressUrl: string;
  serviceType?: RestateServiceType;
  deploymentTag?: DeploymentTagInput;
}) {
  const availableModes = (['send', 'call', 'attach', 'output'] as const).filter(
    (mode) => handler.modes[mode],
  );
  const settingsKey = ['run', ingressUrl, service, handler.name].join('\n');
  const [rememberedBase, setBase] = useRemembered<BaseMode>(
    `${settingsKey}\nbase`,
    () => availableModes[0] ?? 'call',
  );
  const [isScoped, setIsScoped] = useRemembered(
    `${settingsKey}\nscoped`,
    () => false,
  );
  const base = availableModes.includes(rememberedBase)
    ? rememberedBase
    : (availableModes[0] ?? 'call');
  const scopedMode: HandlerMode | undefined =
    base === 'send' ? 'scopedSend' : base === 'call' ? 'scopedCall' : undefined;
  const canScope = Boolean(scopedMode && handler.modes[scopedMode]);
  const mode: HandlerMode =
    isScoped && canScope && scopedMode ? scopedMode : base;
  const operation =
    handler.modes[mode] ??
    handler.modes[base] ??
    Object.values(handler.modes).find(Boolean);
  if (!operation) {
    throw new Error(`Handler ${handler.name} has no operations`);
  }
  const run = useOperationRun({
    service,
    contract,
    operation,
    ingressUrl,
    serviceType,
    draftName: handler.name,
    handlerName: handler.name,
    deploymentTag,
  });

  return {
    ...run,
    handler,
    base,
    setBase,
    availableModes,
    isScoped: isScoped && canScope,
    setIsScoped,
    canScope,
    changedOptions: run.filledOptions + (isScoped && canScope ? 1 : 0),
  };
}

export type HandlerRun = ReturnType<typeof useHandlerRun>;
