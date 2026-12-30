import { useEffect, useState, type RefObject } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import {
  AdminBaseURLProvider,
  APIStatusProvider,
} from '@restate/data-access-admin-api';
import { setQueryClient } from '@restate/util-react-query';
import type { ConsoleEditorHandle } from './editorTypes';
import { IntrospectionConsole } from './IntrospectionConsole';

const editor = vi.hoisted(() => {
  let release: () => void = () => undefined;
  const loaded = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { loaded, release };
});

vi.mock('./.client/ConsoleEditor', async () => {
  await editor.loaded;
  return { ConsoleEditor: TextEditor };
});

function TextEditor({
  defaultValue,
  handleRef,
  onChange,
  onReady,
}: {
  defaultValue: string;
  handleRef: RefObject<ConsoleEditorHandle | null>;
  onChange: (value: string) => void;
  onReady?: () => void;
}) {
  const [value, setValue] = useState(defaultValue);
  useEffect(() => {
    handleRef.current = {
      focus: () => undefined,
      setValue: (text: string) => {
        setValue(text);
        onChange(text);
      },
    } as ConsoleEditorHandle;
    onReady?.();
  }, [handleRef, onChange, onReady]);
  return <textarea aria-label="SQL editor" value={value} readOnly />;
}

beforeAll(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe = vi.fn();
      unobserve = vi.fn();
      disconnect = vi.fn();
    },
  );
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json({ rows: [] })),
  );
});

it('keeps an example picked before the editor has loaded', async () => {
  const client = new QueryClient();
  setQueryClient(client);
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={client}>
      <AdminBaseURLProvider baseUrl="https://restate.test">
        <APIStatusProvider enabled>
          <MemoryRouter>
            <IntrospectionConsole />
          </MemoryRouter>
        </APIStatusProvider>
      </AdminBaseURLProvider>
    </QueryClientProvider>,
  );
  expect(screen.queryByRole('textbox', { name: 'SQL editor' })).toBeNull();

  await user.click(screen.getByRole('button', { name: /Total invocations/ }));
  await act(async () => editor.release());

  const loaded = await screen.findByRole<HTMLTextAreaElement>('textbox', {
    name: 'SQL editor',
  });
  expect(loaded.value).toContain('COUNT');
  expect(
    screen.getByRole<HTMLButtonElement>('button', { name: /^Run/ }).disabled,
  ).toBe(false);
});
