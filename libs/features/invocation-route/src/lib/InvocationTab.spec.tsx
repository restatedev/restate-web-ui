import { act, render as renderTab, waitFor } from '@testing-library/react';
import {
  focusManager,
  QueryClient,
  QueryClientProvider,
} from '@tanstack/react-query';
import type { PropsWithChildren, ReactNode } from 'react';
import type { InvocationStatus } from '@restate/data-access-admin-api-spec';
import { useWorktreeTitle } from '@restate/features-local-dev';
import { RestateError } from '@restate/util-errors';
import { InvocationTab } from './InvocationTab';

const { fetchInvocation } = vi.hoisted(() => ({ fetchInvocation: vi.fn() }));

vi.mock('@restate/data-access-admin-api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@restate/data-access-admin-api')>()),
  useAPIStatus: () => true,
  useAdminBaseUrl: () => 'http://localhost:9070',
  adminApi: (
    _type: string,
    path: string,
    _method: string,
    { parameters }: { parameters: { path: { invocationId: string } } },
  ) => ({
    queryKey: [path, parameters.path.invocationId],
    queryFn: () => fetchInvocation(parameters.path.invocationId),
  }),
}));

vi.mock('./tabIcon', () => ({
  drawBadgedIcon: (appIcon: HTMLImageElement, badge: string) =>
    `${appIcon.src}#${badge}`,
}));

const TARGET = 'acme.Orders/checkout';
const APP_ICONS = ['http://localhost/32.png', 'http://localhost/16.png'];

class LoadedImage {
  onload: (() => void) | null = null;
  #src = '';
  get src() {
    return this.#src;
  }
  set src(src: string) {
    this.#src = src;
    queueMicrotask(() => this.onload?.());
  }
}

function getIcons() {
  return Array.from(
    document.querySelectorAll<HTMLLinkElement>('link[rel="icon"]'),
    (link) => link.href,
  );
}

function getBadgedIcons(badge: string) {
  const icon = `${APP_ICONS[0]}#${badge}`;
  return [...APP_ICONS, icon, icon];
}

function tab(
  status: InvocationStatus,
  { id = 'inv_1', target = TARGET, dataUpdatedAt = Date.now() } = {},
) {
  return (
    <InvocationTab
      key={id}
      invocation={{ id, status, target }}
      dataUpdatedAt={dataUpdatedAt}
    />
  );
}

function render(ui: ReactNode) {
  const client = new QueryClient();
  return renderTab(ui, {
    wrapper: ({ children }: PropsWithChildren) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  });
}

describe('InvocationTab', () => {
  beforeEach(() => {
    vi.stubGlobal('Image', LoadedImage);
    document.head.innerHTML = [
      '<title>Restate - Invocation - inv_1</title>',
      ...APP_ICONS.map((href) => `<link rel="icon" href="${href}">`),
    ].join('');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('shows the status before the target and follows it', () => {
    const { rerender } = render(tab('backing-off'));
    expect(document.title).toBe('Backing off · acme.Orders/checkout');
    rerender(tab('succeeded'));
    expect(document.title).toBe('Succeeded · acme.Orders/checkout');
  });

  it('gives the title and the icon back when the page closes', async () => {
    const { rerender, unmount } = render(tab('running'));
    await waitFor(() => expect(getIcons()).toEqual(getBadgedIcons('running')));
    rerender(tab('paused'));
    await waitFor(() => expect(getIcons()).toEqual(getBadgedIcons('paused')));

    unmount();
    expect(document.title).toBe('Restate - Invocation - inv_1');
    expect(getIcons()).toEqual(APP_ICONS);
  });

  it('puts the app icons back in place, so browsers drop the badge', async () => {
    const { unmount } = render(tab('running'));
    await waitFor(() => expect(getIcons()).toEqual(getBadgedIcons('running')));
    const appIcon = document.querySelector('link[rel="icon"]');
    const added: Node[] = [];
    const observer = new MutationObserver((records) =>
      records.forEach(({ addedNodes }) => added.push(...addedNodes)),
    );
    observer.observe(document.head, { childList: true });

    unmount();
    await waitFor(() => expect(added).toContain(appIcon));
    observer.disconnect();
  });

  it('keeps the badge of an invocation that ended while the page was open', async () => {
    const { rerender } = render(tab('running'));
    rerender(tab('failed'));
    await waitFor(() => expect(getIcons()).toEqual(getBadgedIcons('failed')));
  });

  it('shows no badge for an invocation that had already ended', async () => {
    const { rerender } = render(tab('running'));
    await waitFor(() => expect(getIcons()).toEqual(getBadgedIcons('running')));

    rerender(tab('succeeded', { id: 'inv_2', target: 'Cards/k1/capture' }));
    await act(() => Promise.resolve());
    expect(document.title).toBe('Succeeded · Cards/k1/capture');
    expect(getIcons()).toEqual(APP_ICONS);
  });

  it('keeps the branch name that a worktree puts first', async () => {
    function Page({ status }: { status?: InvocationStatus }) {
      useWorktreeTitle('feature');
      return status ? tab(status) : null;
    }
    const { rerender } = render(<Page status="running" />);
    await waitFor(() =>
      expect(document.title).toBe('feature · Running · acme.Orders/checkout'),
    );
    rerender(<Page status="paused" />);
    await waitFor(() =>
      expect(document.title).toBe('feature · Paused · acme.Orders/checkout'),
    );
    rerender(<Page />);
    await waitFor(() =>
      expect(document.title).toBe('feature · Restate - Invocation - inv_1'),
    );
  });

  describe('in a hidden browser tab', () => {
    const SECOND = 1_000;
    const MINUTE = 60 * SECOND;
    const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
    const setVisible = (isVisible: boolean) =>
      act(() => focusManager.setFocused(isVisible));
    const answer = (status: InvocationStatus) =>
      fetchInvocation.mockResolvedValue({
        id: 'inv_1',
        status,
        target: TARGET,
      });

    beforeEach(() => {
      vi.useFakeTimers();
      fetchInvocation.mockReset();
      answer('running');
    });

    afterEach(() => {
      focusManager.setFocused(undefined);
      vi.useRealTimers();
    });

    it('asks for the status only while hidden and stops at the end', async () => {
      render(tab('running'));
      await wait(MINUTE);
      expect(fetchInvocation).not.toHaveBeenCalled();

      setVisible(false);
      await wait(31 * SECOND);
      expect(fetchInvocation).toHaveBeenCalledTimes(3);
      expect(document.title).toBe(`Running · ${TARGET}`);

      answer('succeeded');
      await wait(15 * SECOND);
      expect(document.title).toBe(`Succeeded · ${TARGET}`);
      expect(getIcons()).toEqual(getBadgedIcons('succeeded'));

      await wait(10 * MINUTE);
      expect(fetchInvocation).toHaveBeenCalledTimes(4);
    });

    it('never asks about an invocation that has ended', async () => {
      render(tab('failed'));
      setVisible(false);
      await wait(10 * MINUTE);
      expect(fetchInvocation).not.toHaveBeenCalled();
    });

    it('keeps the new status until the page has loaded again', async () => {
      const dataUpdatedAt = Date.now();
      const { rerender } = render(tab('running', { dataUpdatedAt }));
      setVisible(false);
      answer('paused');
      await wait(20 * SECOND);

      setVisible(true);
      rerender(tab('running', { dataUpdatedAt }));
      await wait(SECOND);
      expect(document.title).toBe(`Paused · ${TARGET}`);
      expect(getIcons()).toEqual(getBadgedIcons('paused'));

      rerender(tab('running'));
      expect(document.title).toBe(`Running · ${TARGET}`);
      await wait(MINUTE);
      expect(fetchInvocation).toHaveBeenCalledTimes(2);
    });

    it('ignores a late answer once the page shows the end', async () => {
      const { promise, resolve } = Promise.withResolvers();
      fetchInvocation.mockReturnValue(promise);
      const { rerender } = render(tab('running'));
      setVisible(false);
      await wait(SECOND);
      setVisible(true);
      rerender(tab('succeeded'));

      await wait(SECOND);
      resolve({ id: 'inv_1', status: 'running', target: TARGET });
      await wait(SECOND);
      expect(document.title).toBe(`Succeeded · ${TARGET}`);
    });

    it('stops and drops the status when the invocation is gone', async () => {
      render(tab('running'));
      fetchInvocation.mockRejectedValue(
        new RestateError('Not found', undefined, false, undefined, 404),
      );
      setVisible(false);
      await wait(10 * MINUTE);
      expect(fetchInvocation).toHaveBeenCalledTimes(1);
      expect(document.title).toBe('Restate - Invocation - inv_1');
      expect(getIcons()).toEqual(APP_ICONS);
    });

    it('asks once a minute after an error and after 10 minutes', async () => {
      render(tab('running'));
      fetchInvocation.mockRejectedValueOnce(new Error('No connection'));
      setVisible(false);
      await wait(59 * SECOND);
      expect(fetchInvocation).toHaveBeenCalledTimes(1);
      expect(document.title).toBe(`Running · ${TARGET}`);
      await wait(17 * SECOND);
      expect(fetchInvocation).toHaveBeenCalledTimes(3);

      await wait(10 * MINUTE);
      fetchInvocation.mockClear();
      await wait(5 * MINUTE);
      expect(fetchInvocation).toHaveBeenCalledTimes(5);
    });
  });
});
