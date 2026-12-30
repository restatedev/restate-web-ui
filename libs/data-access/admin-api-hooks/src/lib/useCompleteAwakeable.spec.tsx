import { act, cleanup, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { PropsWithChildren } from 'react';
import { RestateError } from '@restate/util-errors';
import {
  InvocationMovedOnError,
  useCompleteAwakeable,
  type CompleteAwakeableVariables,
} from './hooks';

const { getAuthToken, readJournal } = vi.hoisted(() => ({
  getAuthToken: vi.fn<() => string | undefined>(),
  readJournal: vi.fn<() => unknown>(),
}));

vi.mock('@restate/util-api-config', () => ({ getAuthToken }));

vi.mock('@restate/features-restate-context', () => ({
  useRestateContext: () => ({
    ingressUrl: 'http://localhost:8080/',
    isVersionGte: () => true,
  }),
}));

vi.mock('@restate/data-access-admin-api', async (importOriginal) => {
  const original =
    await importOriginal<typeof import('@restate/data-access-admin-api')>();
  return {
    ...original,
    useAPIStatus: () => true,
    useAdminBaseUrl: () => 'http://localhost:9070',
    adminApi: (_type: string, path: string) => ({ queryKey: [path] }),
    uiQueryOptions: (...args: Parameters<typeof original.uiQueryOptions>) => ({
      ...original.uiQueryOptions(...args),
      queryFn: async () => readJournal(),
      retry: false,
    }),
  };
});

const AWAKEABLE_ID = 'sign_16dyu5ojHAOSzL-FqewvryjsHZH-fLyCMAAAAEQ';

const journalWith = (awakeable: { isPending: boolean }, id = AWAKEABLE_ID) => ({
  id: 'inv_1',
  journal: {
    entries: [
      { category: 'notification', type: 'CompleteAwakeable', id, ...awakeable },
    ],
  },
});

describe('useCompleteAwakeable', () => {
  let client: QueryClient;
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    client = new QueryClient();
    fetchMock.mockReset();
    fetchMock.mockImplementation(
      async () => new Response(null, { status: 202 }),
    );
    vi.stubGlobal('fetch', fetchMock);
    getAuthToken.mockReset();
    readJournal.mockReset();
    readJournal.mockReturnValue(journalWith({ isPending: true }));
  });

  afterEach(() => {
    cleanup();
    client.clear();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  function wrapper({ children }: PropsWithChildren) {
    return (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
  }

  async function complete(
    variables: CompleteAwakeableVariables,
    encode?: (value: string) => Promise<string> | string,
  ) {
    const { result } = renderHook(
      () => useCompleteAwakeable('inv_1', { encode }),
      { wrapper },
    );
    await act(() => result.current.mutateAsync(variables));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    return { url, init, headers: new Headers(init?.headers) };
  }

  it('posts the UTF-8 value to the ingress resolve endpoint', async () => {
    const { url, init } = await complete({
      awakeableId: AWAKEABLE_ID,
      action: 'resolve',
      value: '{"approved":true}',
    });

    expect(url).toBe(
      `http://localhost:8080/restate/awakeables/${AWAKEABLE_ID}/resolve`,
    );
    expect(init).toMatchObject({ credentials: 'include', method: 'POST' });
    expect(new TextDecoder().decode(init?.body as Uint8Array)).toBe(
      '{"approved":true}',
    );
  });

  it('posts the bytes produced by the encode option', async () => {
    const encode = vi.fn(async (value: string) => btoa(`encoded:${value}`));

    const { init } = await complete(
      { awakeableId: AWAKEABLE_ID, action: 'resolve', value: 'v' },
      encode,
    );

    expect(encode).toHaveBeenCalledWith('v');
    expect(new TextDecoder().decode(init?.body as Uint8Array)).toBe(
      'encoded:v',
    );
  });

  it('fails without calling the ingress when encoding fails', async () => {
    const { result } = renderHook(
      () =>
        useCompleteAwakeable('inv_1', {
          encode: () => Promise.reject(new Error('Codec failed')),
        }),
      { wrapper },
    );

    const error = await act(() =>
      result.current
        .mutateAsync({
          awakeableId: AWAKEABLE_ID,
          action: 'resolve',
          value: 'v',
        })
        .catch((error: unknown) => error),
    );

    expect(error).toMatchObject({ message: 'Codec failed' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('does not encode the reject message', async () => {
    const encode = vi.fn((value: string) => btoa(value));

    const { init } = await complete(
      { awakeableId: AWAKEABLE_ID, action: 'reject', message: 'nope' },
      encode,
    );

    expect(encode).not.toHaveBeenCalled();
    expect(init?.body).toBe('nope');
  });

  it('posts the failure message to the ingress reject endpoint', async () => {
    const { url, init } = await complete({
      awakeableId: AWAKEABLE_ID,
      action: 'reject',
      message: 'Rejected by operator',
    });

    expect(url).toBe(
      `http://localhost:8080/restate/awakeables/${AWAKEABLE_ID}/reject`,
    );
    expect(init).toMatchObject({
      credentials: 'include',
      method: 'POST',
      body: 'Rejected by operator',
    });
  });

  it('sends the auth token as a bearer token', async () => {
    getAuthToken.mockReturnValue('token-123');

    const { headers } = await complete({
      awakeableId: AWAKEABLE_ID,
      action: 'reject',
      message: 'nope',
    });

    expect(headers.get('authorization')).toBe('Bearer token-123');
  });

  it('sends no authorization header without an auth token', async () => {
    getAuthToken.mockReturnValue(undefined);

    const { headers } = await complete({
      awakeableId: AWAKEABLE_ID,
      action: 'reject',
      message: 'nope',
    });

    expect(headers.has('authorization')).toBe(false);
  });

  it.each([
    ['its awakeable completed', journalWith({ isPending: false })],
    [
      'its invocation completed',
      { ...journalWith({ isPending: true }), completed_at: '2026-12-30' },
    ],
  ])('sends nothing when %s in the meantime', async (_name, journal) => {
    readJournal.mockReturnValue(journal);
    const { result } = renderHook(() => useCompleteAwakeable('inv_1'), {
      wrapper,
    });

    const error = await act(() =>
      result.current
        .mutateAsync({
          awakeableId: AWAKEABLE_ID,
          action: 'reject',
          message: 'x',
        })
        .catch((error: unknown) => error),
    );

    expect(error).toBeInstanceOf(InvocationMovedOnError);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    [
      'only another awakeable completed',
      () => journalWith({ isPending: false }, 'sign_other'),
    ],
    [
      'the journal cannot be read',
      () => {
        throw new Error('offline');
      },
    ],
  ])('still sends when %s', async (_name, read) => {
    readJournal.mockImplementation(read);

    await complete({
      awakeableId: AWAKEABLE_ID,
      action: 'reject',
      message: 'x',
    });
  });

  it('sends when the journal takes too long to read', async () => {
    vi.useFakeTimers();
    readJournal.mockReturnValue(new Promise(() => undefined));

    const completed = complete({
      awakeableId: AWAKEABLE_ID,
      action: 'reject',
      message: 'x',
    });
    await vi.advanceTimersByTimeAsync(2_900);
    expect(fetchMock).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(200);
    await completed;
  });

  it('throws the ingress error message with the response status', async () => {
    fetchMock.mockImplementation(async () =>
      Response.json(
        { code: 400, message: 'Bad awakeable id' },
        { status: 400 },
      ),
    );
    const { result } = renderHook(() => useCompleteAwakeable('inv_1'), {
      wrapper,
    });

    const error = await act(() =>
      result.current
        .mutateAsync({ awakeableId: 'bad', action: 'reject', message: 'x' })
        .catch((error: unknown) => error),
    );

    expect(error).toBeInstanceOf(RestateError);
    expect(error).toMatchObject({ message: 'Bad awakeable id', status: 400 });
  });

  it('throws the response text when the ingress error is not JSON', async () => {
    fetchMock.mockImplementation(
      async () => new Response('Unauthorized', { status: 401 }),
    );
    const { result } = renderHook(() => useCompleteAwakeable('inv_1'), {
      wrapper,
    });

    const error = await act(() =>
      result.current
        .mutateAsync({
          awakeableId: AWAKEABLE_ID,
          action: 'reject',
          message: 'x',
        })
        .catch((error: unknown) => error),
    );

    expect(error).toMatchObject({ message: 'Unauthorized', status: 401 });
  });
});
