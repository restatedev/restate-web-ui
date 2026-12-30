import { act, render as renderTab, waitFor } from '@testing-library/react';
import {
  focusManager,
  QueryClient,
  QueryClientProvider,
} from '@tanstack/react-query';
import type { PropsWithChildren, ReactNode } from 'react';
import type { InvocationStatus } from '@restate/data-access-admin-api-spec';
import { RestateError } from '@restate/util-errors';
import { InvocationTabIcon } from './InvocationTabIcon';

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
  { id = 'inv_1', isRetrying = false, dataUpdatedAt = Date.now() } = {},
) {
  return (
    <InvocationTabIcon
      invocation={{ id, status, isRetrying }}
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

describe('InvocationTabIcon', () => {
  beforeEach(() => {
    vi.stubGlobal('Image', LoadedImage);
    document.head.innerHTML = APP_ICONS.map(
      (href) => `<link rel="icon" href="${href}">`,
    ).join('');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('follows the status and gives the icon back when the page closes', async () => {
    const { rerender, unmount } = render(tab('running'));
    await waitFor(() => expect(getIcons()).toEqual(getBadgedIcons('running')));
    rerender(tab('paused'));
    await waitFor(() => expect(getIcons()).toEqual(getBadgedIcons('paused')));

    unmount();
    expect(getIcons()).toEqual(APP_ICONS);
  });

  it('marks a retry the same way while it runs and while it waits', async () => {
    const { rerender } = render(tab('running', { isRetrying: true }));
    await waitFor(() => expect(getIcons()).toEqual(getBadgedIcons('retrying')));
    rerender(tab('backing-off', { isRetrying: true }));
    await act(() => Promise.resolve());
    expect(getIcons()).toEqual(getBadgedIcons('retrying'));
  });

  it('shows how an invocation ended, also when it ended long ago', async () => {
    render(tab('failed'));
    await waitFor(() => expect(getIcons()).toEqual(getBadgedIcons('failed')));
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

  describe('in a hidden browser tab', () => {
    const SECOND = 1_000;
    const MINUTE = 60 * SECOND;
    const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
    const setVisible = (isVisible: boolean) =>
      act(() => focusManager.setFocused(isVisible));
    const answer = (status: InvocationStatus) =>
      fetchInvocation.mockResolvedValue({ id: 'inv_1', status });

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
      expect(getIcons()).toEqual(getBadgedIcons('running'));

      answer('succeeded');
      await wait(15 * SECOND);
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
      expect(getIcons()).toEqual(getBadgedIcons('paused'));

      rerender(tab('running'));
      await wait(MINUTE);
      expect(getIcons()).toEqual(getBadgedIcons('running'));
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
      resolve({ id: 'inv_1', status: 'running' });
      await wait(SECOND);
      expect(getIcons()).toEqual(getBadgedIcons('succeeded'));
    });

    it('stops and drops the status when the invocation is gone', async () => {
      render(tab('running'));
      fetchInvocation.mockRejectedValue(
        new RestateError('Not found', undefined, false, undefined, 404),
      );
      setVisible(false);
      await wait(10 * MINUTE);
      expect(fetchInvocation).toHaveBeenCalledTimes(1);
      expect(getIcons()).toEqual(APP_ICONS);
    });

    it('waits a minute after an error', async () => {
      render(tab('running'));
      fetchInvocation.mockRejectedValueOnce(new Error('No connection'));
      setVisible(false);
      await wait(59 * SECOND);
      expect(fetchInvocation).toHaveBeenCalledTimes(1);
      expect(getIcons()).toEqual(getBadgedIcons('running'));
      await wait(17 * SECOND);
      expect(fetchInvocation).toHaveBeenCalledTimes(3);
    });

    it('asks less often the longer the tab stays hidden', async () => {
      render(tab('running'));
      setVisible(false);
      const requestsIn = async (minutes: number) => {
        fetchInvocation.mockClear();
        await wait(minutes * MINUTE);
        return fetchInvocation.mock.calls.length;
      };
      expect(await requestsIn(2)).toBe(8);
      await wait(58 * MINUTE);
      expect(await requestsIn(60)).toBe(12);
    });
  });
});
