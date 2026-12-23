import { AdminBaseURLProvider } from '@restate/data-access-admin-api';
import {
  CodecRuntimeProvider,
  type RestateBinaryCodec,
} from '@restate/features-codec';
import { setQueryClient } from '@restate/util-react-query';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EditState, useEditStateContext } from './EditState';

vi.mock('@restate/ui-editor', () => ({
  Editor: ({
    value,
    onInput,
  }: {
    value?: string;
    onInput?: (value: string) => void;
  }) => (
    <textarea
      aria-label="value"
      defaultValue={value}
      onChange={(event) => onInput?.(event.target.value)}
    />
  ),
}));

type Answer = { state: Record<string, string> } | { error: string };
type Save = {
  object_key: string;
  version?: string;
  new_state: Record<string, unknown>;
};

const slowDecoder: RestateBinaryCodec = async (value) => {
  await new Promise((resolve) => setTimeout(resolve, 20));
  if (new TextDecoder().decode(value) === 'undecodable') {
    throw new Error('Cannot decode this value');
  }
  return value;
};
const DECODERS = [slowDecoder];

let answers: ((answer: Answer) => void)[];
let saves: Save[];

function toHex(value: string) {
  return Array.from(new TextEncoder().encode(value), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
}

async function fetchStub(input: Request | string, init?: RequestInit) {
  const request = new Request(input, init);
  const { pathname } = new URL(request.url);
  if (pathname === '/services/acme.Cart/state') {
    saves.push(await request.json());
    return new Response(null, { status: 202 });
  }
  if (pathname === '/version') {
    return Response.json({ version: '1.8.1', features: [] });
  }
  if (pathname === '/query') {
    const { query } = (await request.json()) as { query: string };
    if (!query.includes('FROM state ')) {
      return Response.json({ rows: [] });
    }
    const answer = await new Promise<Answer>((resolve) => {
      answers.push(resolve);
    });
    return 'error' in answer
      ? Response.json({ message: answer.error }, { status: 400 })
      : Response.json({
          rows: Object.entries(answer.state).map(([key, value]) => ({
            key,
            value: toHex(value),
          })),
        });
  }
  return Response.json({}, { status: 404 });
}

async function answerState(answer: Answer) {
  await waitFor(() => expect(answers.length).toBeGreaterThan(0));
  answers.splice(0).forEach((resolve) => resolve(answer));
}

const TARGET = {
  service: 'acme.Cart',
  objectKey: 'cart-1',
  resolveCodecMetadata: false,
};

function Page() {
  const setEditState = useEditStateContext();
  return (
    <>
      <button
        onClick={() =>
          setEditState({ ...TARGET, isEditing: true, isDeleting: false })
        }
      >
        Edit object
      </button>
      <button
        onClick={() =>
          setEditState({
            ...TARGET,
            isEditing: true,
            isDeleting: false,
            key: 'items',
          })
        }
      >
        Edit items
      </button>
      <button
        onClick={() =>
          setEditState({ ...TARGET, isEditing: true, isDeleting: true })
        }
      >
        Delete object
      </button>
    </>
  );
}

function renderPage() {
  const router = createMemoryRouter([
    {
      path: '*',
      element: (
        <EditState>
          <Page />
        </EditState>
      ),
    },
  ]);
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, refetchOnMount: false } },
  });
  setQueryClient(queryClient);
  render(
    <QueryClientProvider client={queryClient}>
      <AdminBaseURLProvider baseUrl="http://localhost:9070">
        <CodecRuntimeProvider decoders={DECODERS}>
          <RouterProvider router={router} />
        </CodecRuntimeProvider>
      </AdminBaseURLProvider>
    </QueryClientProvider>,
  );
  return userEvent.setup();
}

function button(name: string) {
  return screen.getByRole<HTMLButtonElement>('button', { name });
}

function shownKeys() {
  return screen
    .queryAllByPlaceholderText<HTMLInputElement>('key')
    .map((input) => input.value);
}

const originalGetAnimations = Element.prototype.getAnimations;

beforeEach(() => {
  answers = [];
  saves = [];
  Element.prototype.getAnimations = () => [];
  vi.stubGlobal('fetch', vi.fn(fetchStub));
});

afterEach(() => {
  cleanup();
  Element.prototype.getAnimations = originalGetAnimations;
  vi.unstubAllGlobals();
});

describe('EditState', () => {
  it('waits for a fresh copy each time the same object is opened', async () => {
    const user = renderPage();
    await user.click(button('Edit object'));
    await answerState({ state: { items: '1' } });
    await waitFor(() => expect(shownKeys()).toEqual(['items']));
    await user.click(button('Cancel'));

    await user.click(button('Edit object'));
    expect(shownKeys()).toEqual([]);
    await waitFor(() => expect(button('Save').disabled).toBe(true));

    await answerState({ state: { items: '1', coupon: '"SPRING"' } });
    await waitFor(() => expect(shownKeys()).toEqual(['items', 'coupon']));
    await waitFor(() => expect(button('Save').disabled).toBe(false));

    await user.click(button('Save'));
    await waitFor(() => expect(saves).toHaveLength(1));
    expect(saves[0]).toEqual({
      object_key: 'cart-1',
      version: expect.any(String),
      new_state: { items: '1', coupon: '"SPRING"' },
    });
    await answerState({ state: { items: '1', coupon: '"SPRING"' } });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('keeps the dialog open when the state changed before a replacement', async () => {
    const user = renderPage();
    await user.click(button('Edit object'));
    await answerState({ state: { items: '1' } });
    await waitFor(() => expect(button('Save').disabled).toBe(false));

    const value = screen.getByRole('textbox', { name: 'value' });
    await user.clear(value);
    await user.type(value, '2');
    await user.click(button('Save'));
    await waitFor(() => expect(saves).toHaveLength(1));
    await answerState({ state: { items: '1', coupon: '"SPRING"' } });

    await screen.findByText(/so the mutation was discarded/);
    await waitFor(() => expect(shownKeys()).toEqual(['items', 'coupon']));
    await user.type(screen.getAllByRole('textbox', { name: 'value' })[0]!, '3');
    expect(screen.queryByText(/so the mutation was discarded/)).not.toBeNull();

    await user.click(button('Save'));
    await waitFor(() => expect(saves).toHaveLength(2));
    expect(saves[1]?.version).not.toBe(saves[0]?.version);
    await answerState({ state: { items: '13', coupon: '"SPRING"' } });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it.each(['coupon', 'constructor'])(
    'closes the dialog only once the removed key "%s" is gone',
    async (removed) => {
      const user = renderPage();
      await user.click(button('Edit object'));
      await answerState({ state: { items: '1', [removed]: '"x"' } });
      await waitFor(() => expect(button('Save').disabled).toBe(false));
      await user.click(button(`Remove ${removed}`));
      await user.click(button('Save'));
      await waitFor(() => expect(saves).toHaveLength(1));
      expect(saves[0]?.new_state).toEqual({ items: '1' });
      await answerState({
        state: { items: '1', [removed]: '"x"', visits: '9' },
      });
      await screen.findByText(/so the mutation was discarded/);

      await waitFor(() => expect(shownKeys()).toContain(removed));
      await user.click(button(`Remove ${removed}`));
      await user.click(button('Save'));
      await waitFor(() => expect(saves).toHaveLength(2));
      await answerState({ state: { items: '2', visits: '9' } });
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    },
  );

  it('stays open until a queued save is processed', async () => {
    const user = renderPage();
    await user.click(button('Edit object'));
    await answerState({ state: { items: '1', coupon: '"SPRING"' } });
    await waitFor(() => expect(button('Save').disabled).toBe(false));
    await user.click(button('Remove coupon'));
    await user.click(button('Save'));
    await waitFor(() => expect(saves).toHaveLength(1));

    await user.click(document.body);
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(screen.getByRole('dialog')).toBeTruthy();

    await answerState({ state: { items: '1' } });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('deletes the whole state whatever its version', async () => {
    const user = renderPage();
    await user.click(button('Delete object'));
    await answerState({ state: { items: '1' } });
    await waitFor(() => expect(button('Delete').disabled).toBe(false));
    await user.type(screen.getByRole('textbox'), 'delete');
    await user.click(button('Delete'));

    await waitFor(() => expect(saves).toHaveLength(1));
    expect(saves[0]).toEqual({ object_key: 'cart-1', new_state: {} });
    await answerState({ state: {} });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('waits for a fresh copy when a single value is opened again', async () => {
    const user = renderPage();
    await user.click(button('Edit items'));
    await answerState({ state: { items: '1' } });
    await waitFor(() => expect(button('Save').disabled).toBe(false));
    await user.click(button('Cancel'));

    await user.click(button('Edit items'));
    await waitFor(() => expect(button('Save').disabled).toBe(true));
    expect(screen.queryByText('Please update the current value:')).toBeNull();

    await answerState({ state: { items: '2' } });
    await screen.findByText('Please update the current value:');
    expect(
      screen.getByLabelText<HTMLInputElement>('hidden', { selector: 'input' })
        .value,
    ).toBe('2');
  });

  it('waits for a fresh copy when the delete dialog is opened again', async () => {
    const user = renderPage();
    await user.click(button('Delete object'));
    await answerState({ state: { items: '1' } });
    await waitFor(() => expect(button('Delete').disabled).toBe(false));
    await user.click(button('Cancel'));

    await user.click(button('Delete object'));
    await waitFor(() => expect(button('Delete').disabled).toBe(true));
    await answerState({ state: { items: '1' } });
    await waitFor(() => expect(button('Delete').disabled).toBe(false));
  });

  it('keeps the form on screen while a save closes the dialog', async () => {
    const user = renderPage();
    await user.click(button('Edit object'));
    await answerState({ state: { items: '1' } });
    await waitFor(() => expect(button('Save').disabled).toBe(false));

    const shown = new Set<string>();
    const observer = new MutationObserver(() => {
      if (screen.queryByRole('dialog')) {
        shown.add(shownKeys().join());
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });

    const value = screen.getByRole('textbox', { name: 'value' });
    await user.clear(value);
    await user.type(value, '2');
    await user.click(button('Save'));
    await waitFor(() => expect(saves[0]?.new_state).toEqual({ items: '2' }));
    Element.prototype.getAnimations = () => [
      {
        playState: 'running',
        finished: new Promise((resolve) => setTimeout(resolve, 200)),
      } as unknown as Animation,
    ];
    await answerState({ state: { items: '2' } });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    observer.disconnect();
    expect([...shown]).toEqual(['items']);
  });

  it('does not let Save replace a state that failed to load', async () => {
    const user = renderPage();
    await user.click(button('Edit object'));
    await answerState({ state: { items: '1' } });
    await waitFor(() => expect(shownKeys()).toEqual(['items']));
    await user.click(button('Cancel'));

    await user.click(button('Edit object'));
    await answerState({ error: 'Query failed' });
    await screen.findByText(/Query failed/);
    expect(shownKeys()).toEqual([]);
    expect(button('Save').disabled).toBe(true);
  });

  it('does not save a value that failed to decode', async () => {
    const user = renderPage();
    await user.click(button('Edit items'));
    await answerState({ state: { items: '1' } });
    await waitFor(() => expect(button('Save').disabled).toBe(false));
    await user.click(button('Cancel'));

    await user.click(button('Edit items'));
    await answerState({ state: { items: 'undecodable' } });
    await screen.findByText(
      "This value can't be decoded, so it can't be edited here.",
    );
    expect(screen.getAllByText(/Cannot decode this value/)).not.toHaveLength(0);
    expect(button('Save').disabled).toBe(true);
  });

  it('does not recreate a key that was deleted since the list loaded', async () => {
    const user = renderPage();
    await user.click(button('Edit items'));
    await answerState({ state: { items: '1' } });
    await waitFor(() => expect(button('Save').disabled).toBe(false));
    await user.click(button('Cancel'));

    await user.click(button('Edit items'));
    await answerState({ state: { total: '2' } });
    await screen.findByText(/This state key no longer exists/);
    expect(button('Save').disabled).toBe(true);
    expect(saves).toHaveLength(0);
  });

  it('saves once when Save is clicked again while the dialog closes', async () => {
    const user = renderPage();
    await user.click(button('Edit object'));
    await answerState({ state: { items: '1' } });
    await waitFor(() => expect(button('Save').disabled).toBe(false));

    Element.prototype.getAnimations = () => [
      {
        playState: 'running',
        finished: new Promise((resolve) => setTimeout(resolve, 500)),
      } as unknown as Animation,
    ];
    await user.click(button('Save'));
    await answerState({ state: { items: '1' } });
    await waitFor(() =>
      expect(
        screen.queryByText('Please update the current keys and values:'),
      ).not.toBeNull(),
    );
    await new Promise((resolve) => setTimeout(resolve, 50));
    const save = screen.queryByRole<HTMLButtonElement>('button', {
      name: 'Save',
      hidden: true,
    });
    if (save) {
      await user.click(save);
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(saves).toHaveLength(1);
  });
});
