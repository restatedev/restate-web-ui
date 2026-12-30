// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FeatureFlags } from '@restate/util-feature-flag';
import { ScopeAndSearch } from './ScopeAndSearch';

const { scopeRef } = vi.hoisted(() => ({
  scopeRef: { current: undefined as string | undefined },
}));

vi.mock('@restate/features-restate-context', () => ({
  useRestateContext: () => ({ scope: scopeRef.current }),
}));

vi.mock('@restate/features-scope-switcher', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  ScopeSwitcher: () => <li>Scope switcher</li>,
}));

vi.mock('./CommandPaletteProvider', () => ({
  useCommandPalette: () => ({ open: vi.fn(), shortcut: '⌘K' }),
}));

describe('ScopeAndSearch', () => {
  afterEach(() => {
    cleanup();
    localStorage.clear();
    scopeRef.current = undefined;
  });

  it.each([
    { flag: false, scope: undefined, hasSwitcher: false },
    { flag: false, scope: 'acme.eu', hasSwitcher: true },
    { flag: true, scope: undefined, hasSwitcher: true },
  ])('%j', async ({ flag, scope, hasSwitcher }) => {
    if (flag) localStorage.setItem('FEATURE_SCOPE_SWITCHER', 'true');
    scopeRef.current = scope;
    render(
      <FeatureFlags>
        <MemoryRouter>
          <ul>
            <ScopeAndSearch />
          </ul>
        </MemoryRouter>
      </FeatureFlags>,
    );
    expect(screen.getByRole('button', { name: /Search/ })).toBeTruthy();
    await waitFor(() =>
      expect(Boolean(screen.queryByText('Scope switcher'))).toBe(hasSwitcher),
    );
  });
});
