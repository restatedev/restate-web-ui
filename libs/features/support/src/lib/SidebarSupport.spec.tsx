import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type * as Layout from '@restate/ui-layout';
import { MemoryRouter } from 'react-router';
import { vi } from 'vitest';
import { SidebarSupport } from './SidebarSupport';

const sidebar = vi.hoisted(() => ({ isCollapsed: false }));

vi.mock('@restate/ui-layout', async (importOriginal) => ({
  ...(await importOriginal<typeof Layout>()),
  useSidebar: () => sidebar,
}));

async function openMenu() {
  render(
    <MemoryRouter>
      <SidebarSupport />
    </MemoryRouter>,
  );
  await userEvent.click(screen.getByRole('button', { name: 'Docs and help' }));
  return screen.getAllByRole('menuitem');
}

const labels = (items: HTMLElement[]) =>
  items.map((item) => item.querySelector('span span span')?.textContent);

describe('SidebarSupport', () => {
  beforeEach(() => {
    sidebar.isCollapsed = false;
    HTMLElement.prototype.getAnimations = () => [];
    vi.stubGlobal('matchMedia', () => ({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('opens the menu links in a new tab', async () => {
    const items = await openMenu();
    expect(labels(items)).toEqual([
      'Documentation',
      'Examples',
      'AI examples',
      'Report an issue',
    ]);
    for (const item of items) {
      expect(item.getAttribute('href')).toMatch(/^https:\/\//);
      expect(item.getAttribute('target')).toBe('_blank');
      expect(item.getAttribute('rel')).toContain('noopener');
    }
  });

  it('links to the chats and the repository beside the theme', () => {
    render(
      <MemoryRouter>
        <SidebarSupport />
      </MemoryRouter>,
    );
    expect(
      screen
        .getAllByRole('link')
        .map((link) => link.getAttribute('aria-label')),
    ).toEqual(['Discord', 'Slack', 'GitHub']);
    expect(screen.getByRole('radiogroup', { name: 'Theme' })).toBeTruthy();
  });

  it('moves the chats into the menu when the sidebar is collapsed', async () => {
    sidebar.isCollapsed = true;
    const items = await openMenu();
    expect(labels(items)).toEqual([
      'Documentation',
      'Examples',
      'AI examples',
      'Discord',
      'Slack',
      'Report an issue',
    ]);
  });
});
