import { useMemo } from 'react';
import { useRestateContext } from '@restate/features-restate-context';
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
import type { PickedDeployment } from './Frame';

function isAdvancedParameter(parameter: ContractParameter) {
  return (
    !parameter.required &&
    parameter.role !== undefined &&
    parameter.role !== 'key' &&
    parameter.role !== 'deploymentVersion'
  );
}

function isFormParameter(parameter: ContractParameter) {
  return parameter.role !== 'deploymentVersion';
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
  deployment,
}: {
  service: string;
  contract: ServiceContract;
  operation: ContractOperation;
  ingressUrl: string;
  serviceType?: RestateServiceType;
  draftName: string;
  handlerName?: string;
  deployment?: PickedDeployment;
}) {
  const { scope: pickedScope } = useRestateContext();
  const fetcher = usePlaygroundFetcher(service, handlerName, deployment?.id);
  const [apiKeyState, setApiKeyState] = useApiKey(ingressUrl);
  const apiKey = apiKeyState.isVisible ? apiKeyState.value : '';
  const runner = useRunner({
    service,
    contract,
    operation,
    ingressUrl,
    pickedScope,
    fetcher,
    draftName,
    apiKey,
    deploymentVersion: deployment?.version,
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
        isFormParameter(parameter) &&
        !isAdvancedParameter(parameter) &&
        !isScopeParameter(parameter),
    ),
    canPickDeployment: runner.parameters.some(
      (parameter) => parameter.role === 'deploymentVersion',
    ),
    deploymentVersion: deployment?.version,
    advancedParameters,
    scopeParameters: runner.parameters.filter(isScopeParameter),
    filledOptions:
      advancedParameters.filter(
        (parameter) => runner.parameterValue(parameter) !== '',
      ).length + (apiKey ? 1 : 0),
    requiresApiKey: contract.security.bearer,
    apiKeyState,
    setApiKeyState,
    submit: () => (runner.isSending ? [] : runner.submit()),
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
  deployment,
}: {
  service: string;
  contract: ServiceContract;
  handler: ContractHandler;
  ingressUrl: string;
  serviceType?: RestateServiceType;
  deployment?: PickedDeployment;
}) {
  const availableModes = (['send', 'call', 'attach', 'output'] as const).filter(
    (mode) => handler.modes[mode],
  );
  const { scope: pickedScope } = useRestateContext();
  const settingsKey = [
    'run',
    ingressUrl,
    pickedScope ?? '',
    service,
    handler.name,
  ].join('\n');
  const [rememberedBase, setBase] = useRemembered<BaseMode>(
    `${settingsKey}\nbase`,
    () => availableModes[0] ?? 'call',
  );
  const [isScoped, setIsScoped] = useRemembered(`${settingsKey}\nscoped`, () =>
    Boolean(pickedScope),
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
    deployment,
  });
  const scope =
    isScoped && canScope ? run.runner.roleValue('scope') : undefined;
  const changesFlowControl =
    canScope &&
    (scope !== pickedScope || Boolean(run.runner.roleValue('limitKey')));

  return {
    ...run,
    handler,
    base,
    setBase,
    availableModes,
    isScoped: isScoped && canScope,
    setIsScoped,
    canScope,
    scope,
    changedOptions: run.filledOptions + (changesFlowControl ? 1 : 0),
  };
}

export type HandlerRun = ReturnType<typeof useHandlerRun>;
