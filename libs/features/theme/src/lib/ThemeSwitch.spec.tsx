import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vi } from 'vitest';
import { setThemePreference, THEME_STORAGE_KEY } from './themePreference';
import { ThemeSwitch } from './ThemeSwitch';

const storedTheme = () => window.localStorage.getItem(THEME_STORAGE_KEY);

describe('ThemeSwitch', () => {
  beforeEach(() => {
    HTMLElement.prototype.getAnimations = () => [];
    vi.stubGlobal('matchMedia', () => ({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    setThemePreference('system');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('shows all three themes and stores the chosen one', async () => {
    render(<ThemeSwitch />);
    expect(
      screen
        .getByRole('radio', { name: 'Same as system' })
        .getAttribute('aria-checked'),
    ).toBe('true');

    await userEvent.click(screen.getByRole('radio', { name: 'Dark' }));
    expect(storedTheme()).toBe('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');

    await userEvent.click(
      screen.getByRole('radio', { name: 'Same as system' }),
    );
    expect(storedTheme()).toBeNull();
    expect(document.documentElement.dataset.theme).toBe('light');
  });

  it('goes through the themes with one button when compact', async () => {
    render(<ThemeSwitch isCompact />);
    for (const [name, theme] of [
      ['Theme: Same as system. Switch to Light', 'light'],
      ['Theme: Light. Switch to Dark', 'dark'],
      ['Theme: Dark. Switch to Same as system', null],
    ] as const) {
      await userEvent.click(screen.getByRole('button', { name }));
      expect(storedTheme()).toBe(theme);
    }
  });
});
