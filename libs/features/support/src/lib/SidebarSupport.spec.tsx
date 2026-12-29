import type * as Layout from '@restate/ui-layout';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { vi } from 'vitest';
import { SidebarSupport } from './SidebarSupport';

const sidebar = vi.hoisted(() => ({ isCollapsed: false }));

vi.mock('@restate/ui-layout', async (importOriginal) => ({
  ...(await importOriginal<typeof Layout>()),
  useSidebar: () => sidebar,
}));

describe('SidebarSupport', () => {
  beforeEach(() => {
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

  it.each([
    { isCollapsed: false, theme: 'radiogroup', name: 'Theme' },
    {
      isCollapsed: true,
      theme: 'button',
      name: 'Theme: Same as system. Switch to Light',
    },
  ])(
    'opens every link in a new tab beside the theme, collapsed: $isCollapsed',
    ({ isCollapsed, theme, name }) => {
      sidebar.isCollapsed = isCollapsed;
      render(
        <MemoryRouter>
          <SidebarSupport />
        </MemoryRouter>,
      );
      for (const link of [
        'Documentation',
        'Examples',
        'AI examples',
        'Discord',
        'Slack',
        'GitHub',
      ]) {
        const element = screen.getByRole('link', { name: link });
        expect(element.getAttribute('href')).toMatch(/^https:\/\//);
        expect(element.getAttribute('target')).toBe('_blank');
      }
      expect(screen.getByRole(theme, { name })).toBeTruthy();
    },
  );
});
