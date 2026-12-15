import { render, screen } from '@testing-library/react';
import { IconName } from '@restate/ui-icons';
import { describe, expect, it } from 'vitest';
import { Header } from './Header';

describe('Header', () => {
  it('renders the neutral header by default', () => {
    render(<Header>Identity</Header>);

    expect(
      screen.getByRole('banner').querySelector('[data-header-surface]')
        ?.className,
    ).toContain('border-default');
    expect(screen.getByText('Identity')).toBeTruthy();
  });

  it('renders the type nameplate', () => {
    render(
      <Header icon={IconName.VirtualObject} iconLabel="Virtual Object">
        Identity
      </Header>,
    );

    const nameplate = screen.getByRole('img', { name: 'Virtual Object' });
    expect(nameplate).toBeTruthy();
    expect(nameplate.className).toContain('bg-accent-subtle');
    expect(nameplate.textContent).toContain('Virtual Object');
  });

  it('renders a status-aware background', () => {
    render(<Header intent="warning">Backing off</Header>);

    expect(
      screen.getByRole('banner').querySelector('[data-header-surface]')
        ?.className,
    ).toContain('border-warning');
    expect(
      screen.getByRole('banner').querySelector('[data-header-surface]')
        ?.className,
    ).toContain('from-warning-muted');
  });

  it('keeps the list link and actions inside one sticky header', () => {
    const { container } = render(
      <Header
        trail={<nav aria-label="Breadcrumb">Trail</nav>}
        actions={<button>Resume</button>}
      >
        Identity
      </Header>,
    );

    const trail = container.querySelector('[data-header-trail]');
    expect(trail?.classList.contains('bg-canvas')).toBe(true);
    expect(
      screen.getByRole('navigation', { name: 'Breadcrumb' }).textContent,
    ).toBe('Trail');
    const banner = screen.getByRole('banner');
    expect(banner.className).toContain('sticky');
    expect(banner.classList.contains('bg-canvas')).toBe(false);
    expect(screen.queryByRole('img')).toBeNull();
    expect(banner.className).not.toContain('after:');
    const surface = banner.querySelector('[data-header-surface]');
    expect(surface?.className).not.toContain('shadow-');
    expect(surface?.parentElement?.className).toContain('before:bg-canvas');
    expect(surface?.parentElement?.className).toContain('before:h-1/2');
    expect(banner.contains(screen.getByRole('navigation'))).toBe(true);
    expect(banner.contains(screen.getByText('Identity'))).toBe(true);
    expect(
      banner.contains(screen.getByRole('button', { name: 'Resume' })),
    ).toBe(true);
  });

  it('omits the trail row when no trail is provided', () => {
    const { container } = render(<Header>Identity</Header>);

    expect(container.querySelector('[data-header-trail]')).toBeNull();
    expect(screen.getByRole('banner').textContent).toBe('Identity');
  });
});
