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

const contract = parseServiceContract({
  openapi: '3.1.0',
  info: { title: 'acme.Greeter', version: '1' },
  paths: {
    '/restate/send/acme.Greeter/greet': { post: { responses: {} } },
    '/restate/scope/{scope}/send/acme.Greeter/greet': {
      parameters: [
        {
          name: 'scope',
          in: 'path',
          required: true,
          schema: { type: 'string' },
        },
      ],
      post: { responses: {} },
    },
  },
});

function openForm(ingressUrl: string, scope?: string) {
  context.scope = scope;
  const handler = contract.handlers[0];
  if (!handler) {
    throw new Error('The contract has no handlers');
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
    act(() => {
      const scope = first.result.current.scopeParameters.find(
        ({ role }) => role === 'scope',
      );
      if (scope) {
        first.result.current.runner.setParameter(scope, 'acme.us');
      }
    });

    expect(first.path()).toBe(SCOPED('acme.us'));
    expect(first.result.current.changedOptions).toBe(1);
    expect(openForm('http://third', 'acme.eu').path()).toBe(SCOPED('acme.us'));
    expect(openForm('http://third', 'acme.asia').path()).toBe(
      SCOPED('acme.asia'),
    );
    expect(openForm('http://third').path()).toBe(UNSCOPED);
  });
});
