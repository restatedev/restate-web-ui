import { act, render, waitFor } from '@testing-library/react';
import type { InvocationStatus } from '@restate/data-access-admin-api-spec';
import { useWorktreeTitle } from '@restate/features-local-dev';
import { InvocationTab } from './InvocationTab';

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
  { id = 'inv_1', target = 'acme.Orders/checkout' } = {},
) {
  return <InvocationTab key={id} invocation={{ status, target }} />;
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
});
