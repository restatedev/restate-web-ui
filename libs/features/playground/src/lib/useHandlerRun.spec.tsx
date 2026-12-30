import { act, renderHook } from '@testing-library/react';
import { parseServiceContract } from '@restate/util-openapi';
import { useHandlerRun } from './useHandlerRun';

const context = vi.hoisted(() => ({ scope: undefined as string | undefined }));

vi.mock('@restate/features-restate-context', () => ({
  useRestateContext: () => context,
}));
vi.mock('./usePlaygroundFetcher', () => ({
  usePlaygroundFetcher: () => fetch,
}));

function handlerPaths(handler: string) {
  return {
    [`/restate/send/acme.Greeter/${handler}`]: { post: { responses: {} } },
    [`/restate/scope/{scope}/send/acme.Greeter/${handler}`]: {
      parameters: [
        {
          name: 'scope',
          in: 'path',
          required: true,
          schema: { type: 'string' },
        },
        {
          name: 'x-restate-limit-key',
          in: 'header',
          schema: { type: 'string' },
        },
      ],
      post: { responses: {} },
    },
  };
}

const contract = parseServiceContract({
  openapi: '3.1.0',
  info: { title: 'acme.Greeter', version: '1' },
  paths: { ...handlerPaths('greet'), ...handlerPaths('wave') },
});

function openForm(ingressUrl: string, scope?: string, name = 'greet') {
  context.scope = scope;
  const handler = contract.handlers.find(
    (candidate) => candidate.name === name,
  );
  if (!handler) {
    throw new Error(`The contract has no handler ${name}`);
  }
  const { result } = renderHook(() =>
    useHandlerRun({
      service: contract.name,
      contract,
      handler,
      ingressUrl,
    }),
  );
  return {
    result,
    path: () => new URL(result.current.runner.request.url).pathname,
    fill: (role: 'scope' | 'limitKey', value: string) =>
      act(() => {
        const parameter = result.current.scopeParameters.find(
          (candidate) => candidate.role === role,
        );
        if (!parameter) {
          throw new Error(`The form has no ${role}`);
        }
        result.current.runner.setParameter(parameter, value);
      }),
  };
}

const SCOPED = (scope: string) =>
  `/restate/scope/${scope}/send/acme.Greeter/greet`;
const UNSCOPED = '/restate/send/acme.Greeter/greet';

describe('useHandlerRun', () => {
  it('sends to the picked scope and counts it as no change', () => {
    const { result, path } = openForm('http://first', 'acme.eu');

    expect(path()).toBe(SCOPED('acme.eu'));
    expect(result.current.scope).toBe('acme.eu');
    expect(result.current.changedOptions).toBe(0);
  });

  it('sends without a scope when none is picked', () => {
    const { result, path } = openForm('http://second');

    expect(path()).toBe(UNSCOPED);
    expect(result.current.scope).toBeUndefined();
    expect(result.current.changedOptions).toBe(0);
  });

  it('remembers another scope only where it was set', () => {
    const first = openForm('http://third', 'acme.eu');
    first.fill('scope', 'acme.us');

    expect(first.path()).toBe(SCOPED('acme.us'));
    expect(first.result.current.changedOptions).toBe(1);
    expect(openForm('http://third', 'acme.eu').path()).toBe(SCOPED('acme.us'));
    expect(openForm('http://third', 'acme.asia').path()).toBe(
      SCOPED('acme.asia'),
    );
    expect(openForm('http://third').path()).toBe(UNSCOPED);
  });

  it('keeps the picked scope for the other handlers of the service', () => {
    openForm('http://fifth', 'acme.eu').fill('scope', 'acme.us');

    const other = openForm('http://fifth', 'acme.eu', 'wave');
    expect(other.path()).toBe('/restate/scope/acme.eu/send/acme.Greeter/wave');
    expect(other.result.current.changedOptions).toBe(0);
  });

  it('counts a remembered limit key as a change', () => {
    openForm('http://fourth', 'acme.eu').fill('limitKey', 'user.42');

    const reopened = openForm('http://fourth', 'acme.eu').result.current;
    expect(reopened.runner.roleValue('limitKey')).toBe('user.42');
    expect(reopened.changedOptions).toBe(1);
    expect(
      openForm('http://fourth', 'acme.us').result.current.changedOptions,
    ).toBe(0);
  });
});
