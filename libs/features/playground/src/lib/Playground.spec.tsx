import { fireEvent, render, screen } from '@testing-library/react';
import { parseServiceContract } from '@restate/util-openapi';
import { MemoryRouter } from 'react-router';
import { Playground } from './Playground';

const context = vi.hoisted(() => ({
  baseUrl: '',
  scope: undefined as string | undefined,
}));
const loaded = vi.hoisted(() => ({ current: {} }));

vi.mock('@restate/features-restate-context', () => ({
  useRestateContext: () => context,
}));
vi.mock('./usePlaygroundFetcher', () => ({
  usePlaygroundFetcher: () => fetch,
}));
vi.mock('./Frame', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./Frame')>()),
  HandlerSwitcher: () => null,
  useServiceHandler: () => loaded.current,
}));
vi.mock('./BodyEditor', () => ({
  BodyEditor: ({
    ariaLabel,
    value,
    onChange,
  }: {
    ariaLabel: string;
    value: string;
    onChange: (value: string) => void;
  }) => (
    <textarea
      aria-label={ariaLabel}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    />
  ),
}));

const contract = parseServiceContract({
  openapi: '3.1.0',
  info: { title: 'acme.Signup', version: '1' },
  paths: {
    '/restate/send/acme.Signup/{key}/run': { post: { responses: {} } },
    '/restate/output': {
      post: {
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { type: 'object' } } },
        },
        responses: {},
      },
    },
  },
});

function playground(scope: string) {
  context.scope = scope;
  return (
    <MemoryRouter>
      <Playground
        service={contract.name}
        onSelect={() => undefined}
        showNavigation={false}
      />
    </MemoryRouter>
  );
}

describe('Playground', () => {
  it('keeps the target of a lookup in its own scope', () => {
    loaded.current = {
      contract,
      tool: contract.invocationTools[0],
      handlerKinds: new Map(),
      ingressUrl: 'http://ingress',
      select: () => undefined,
    };
    const target = () => screen.getByRole<HTMLTextAreaElement>('textbox');
    const { rerender } = render(playground('acme.eu'));
    fireEvent.change(target(), { target: { value: '{"workflowKey":"eve"}' } });

    rerender(playground('acme.us'));
    expect(target().value).not.toContain('eve');
    fireEvent.change(target(), { target: { value: '{"workflowKey":"uma"}' } });

    rerender(playground('acme.eu'));
    expect(target().value).toBe('{"workflowKey":"eve"}');
  });
});
