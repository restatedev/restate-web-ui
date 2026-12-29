import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { ServiceTarget } from './ServiceTarget';
import { Target, parseTarget } from './Target';

const serviceCatalog = vi.hoisted(
  () => new Map<string, { ty: 'Service' | 'VirtualObject' | 'Workflow' }>(),
);

vi.mock('@restate/data-access-admin-api-hooks', () => ({
  useServiceCatalog: () => ({ data: serviceCatalog }),
}));

function renderTarget(component: React.ReactNode) {
  return render(<MemoryRouter>{component}</MemoryRouter>);
}

describe('ServiceTarget', () => {
  beforeEach(() => {
    serviceCatalog.clear();
  });

  it.each(['fit', 'tight'] as const)(
    'hides the scope of a %s target but keeps it in the link',
    (density) => {
      renderTarget(
        <ServiceTarget
          scope="acme.eu"
          service="acme.Cart"
          serviceKey="cart.1"
          serviceType="VirtualObject"
          density={density}
          showScope={false}
        />,
      );

      expect(screen.queryByText('acme.eu')).toBeNull();
      expect(
        screen
          .getByRole('link', {
            name: 'Open Virtual Object acme.Cart / cart.1',
          })
          .getAttribute('href'),
      ).toContain('scope=acme.eu');
    },
  );

  it('separates a scoped Virtual Object identity from its handler link', () => {
    const { container } = renderTarget(
      <ServiceTarget
        scope="tenant-a"
        service="Counter"
        serviceKey="user-1"
        handler="add"
        serviceType="VirtualObject"
        variant="header"
      />,
    );

    expect(screen.getByText('Scope')).toBeTruthy();
    expect(screen.getByText('tenant-a')).toBeTruthy();
    expect(screen.queryByText('/')).toBeNull();
    expect(
      screen
        .getByRole('link', { name: 'Open service Counter' })
        .getAttribute('href'),
    ).toBe('/services/Counter');
    const identityLink = screen.getByRole('link', {
      name: 'Open Virtual Object Counter / user-1',
    });
    expect(identityLink.getAttribute('href')).toBe(
      '/virtual-objects/Counter/user-1?scope=tenant-a',
    );
    expect(
      screen
        .getByText('user-1')
        .closest('[data-chip-segment-inner]')
        ?.querySelector('svg'),
    ).toBeTruthy();
    expect(
      screen
        .getByText('Counter')
        .closest('[data-chip-segment-inner]')
        ?.getAttribute('class'),
    ).toContain('pl-2');
    expect(
      screen
        .getByText('Counter')
        .closest('[data-chip-segment-inner]')
        ?.querySelector('svg')
        ?.getAttribute('class'),
    ).toContain('h-3');
    expect(
      screen
        .getByText('user-1')
        .closest('[data-chip-segment-inner]')
        ?.getAttribute('class'),
    ).toContain('pl-2');
    expect(
      screen.getByText('user-1').closest('[data-chip]')?.getAttribute('class'),
    ).toContain('calc(100%-var(--chip-slope))_100%');
    const scopeGroup = container
      .querySelector('[data-scope]')
      ?.closest('[data-chip-group]');
    const targetRoot = container.querySelector('[data-service-target]');
    expect(targetRoot?.getAttribute('class')).toContain('min-w-0');
    expect(targetRoot?.firstElementChild?.getAttribute('class')).toContain(
      'min-w-0',
    );
    expect(targetRoot?.firstElementChild?.getAttribute('class')).toContain(
      'flex-auto',
    );
    expect(scopeGroup?.getAttribute('class')).toContain('mix-blend-normal!');
    expect(scopeGroup?.getAttribute('class')).toContain(
      '[&>[data-chip]]:mix-blend-tone',
    );
    expect(scopeGroup?.getAttribute('class')).toContain(
      '[&>[data-chip]:not(:first-child)]:-ml-px',
    );
    expect(scopeGroup?.children).toHaveLength(4);
    expect(scopeGroup?.getAttribute('class')).toContain(
      '[&_[data-chip]]:[--chip-height:1.75rem]',
    );
    expect(scopeGroup?.getAttribute('class')).not.toContain(
      '[&_[data-chip]]:[--chip-height:1.5rem]',
    );
    expect(
      container.querySelector('[data-scope]')?.getAttribute('class'),
    ).toContain('flex-[0_1_auto]');
    expect(
      screen.getByText('Counter').closest('[data-chip]')?.getAttribute('class'),
    ).toContain('flex-[0_1_auto]');
    expect(
      screen.getByText('user-1').closest('[data-chip]')?.getAttribute('class'),
    ).toContain('flex-[0_2_auto]');
    expect(
      screen
        .getByText('tenant-a')
        .closest('[data-chip-segment-inner]')
        ?.getAttribute('class'),
    ).toContain('max-w-none');
    const handlerLink = screen.getByRole('link', {
      name: 'Open Counter / add handler',
    });
    expect(handlerLink.getAttribute('href')).toBe(
      '/services/Counter?handler=add',
    );
    expect(handlerLink.closest('[data-chip]')?.getAttribute('class')).toContain(
      'flex-[0_1_auto]',
    );
    expect(
      Array.from(container.querySelectorAll('[data-chip-segment-inner]')).some(
        (segment) =>
          /max-w-\[\d+rem\]/.test(segment.getAttribute('class') ?? ''),
      ),
    ).toBe(false);
    const handlerIcon = screen
      .getByText('add()')
      .closest('[data-chip-segment-inner]')
      ?.querySelector('svg');
    expect(handlerIcon?.getAttribute('class')).toContain('h-5');
    expect(handlerIcon?.getAttribute('class')).toContain('-mr-1');
    const keyChip = screen.getByText('user-1').closest('[data-chip]');
    const handlerChip = screen.getByText('add()').closest('[data-chip]');
    expect(
      screen
        .getByText('Counter')
        .closest('[data-chip]')
        ?.querySelector('.lucide-chevron-right'),
    ).toBeNull();
    expect(keyChip?.querySelector('.lucide-chevron-right')).toBeTruthy();
    expect(handlerChip?.querySelector('.lucide-chevron-right')).toBeTruthy();
    expect(container.querySelectorAll('.lucide-chevron-right')).toHaveLength(2);
    expect(container.querySelectorAll('[data-chip-group]')).toHaveLength(1);
  });

  it('connects service and handler chips when there is no service key', () => {
    const { container } = renderTarget(
      <ServiceTarget
        scope="tenant-a"
        service="Greeter"
        handler="greet"
        serviceType="Service"
      />,
    );

    expect(
      screen
        .getByRole('link', { name: 'Open service Greeter' })
        .getAttribute('href'),
    ).toBe('/services/Greeter');
    const handlerLink = screen.getByRole('link', {
      name: 'Open Greeter / greet handler',
    });
    expect(handlerLink.getAttribute('href')).toBe(
      '/services/Greeter?handler=greet',
    );
    expect(container.querySelectorAll('[data-chip-group]')).toHaveLength(1);
    expect(
      container.querySelector('[data-chip-group]')?.getAttribute('class'),
    ).toContain('[&>[data-chip]:not(:first-child)]:-ml-0.5');
    expect(
      container.querySelector('[data-chip-group]')?.getAttribute('class'),
    ).toContain('[&_[data-chip]]:[--chip-slope:5px]');
    expect(
      screen.queryByRole('link', { name: /open virtual object/i }),
    ).toBeNull();
    expect(screen.queryByRole('link', { name: /workflow run/i })).toBeNull();
    expect(
      screen
        .getByText('Greeter')
        .closest('[data-chip]')
        ?.querySelector('.lucide-chevron-right'),
    ).toBeTruthy();
    expect(
      screen
        .getByText('greet()')
        .closest('[data-chip]')
        ?.querySelector('.lucide-chevron-right'),
    ).toBeTruthy();
    expect(container.querySelectorAll('.lucide-chevron-right')).toHaveLength(2);
  });

  it('configures every segment link independently', () => {
    renderTarget(
      <ServiceTarget
        scope="tenant-a"
        service="Counter"
        serviceKey="user-1"
        handler="add"
        serviceType="VirtualObject"
        links={{
          scope: { href: '/scopes/tenant-a', ariaLabel: 'Open target scope' },
          service: { href: '/services/Counter' },
          serviceKey: { href: '/objects/Counter/user-1' },
          handler: { href: '/handlers/Counter/add' },
        }}
      />,
    );

    expect(
      screen
        .getByRole('link', { name: 'Open target scope' })
        .getAttribute('href'),
    ).toBe('/scopes/tenant-a');
    expect(
      screen
        .getByRole('link', { name: 'Open service Counter' })
        .getAttribute('href'),
    ).toBe('/services/Counter');
    expect(
      screen
        .getByRole('link', { name: 'Open service key user-1' })
        .getAttribute('href'),
    ).toBe('/objects/Counter/user-1');
    expect(
      screen
        .getByRole('link', { name: 'Open Counter / add handler' })
        .getAttribute('href'),
    ).toBe('/handlers/Counter/add');
  });

  it('allows all segment links to be disabled', () => {
    renderTarget(
      <ServiceTarget
        scope="tenant-a"
        service="Counter"
        serviceKey="user-1"
        handler="add"
        serviceType="VirtualObject"
        links={false}
      />,
    );

    expect(screen.queryAllByRole('link')).toHaveLength(0);
  });

  it('only links the service on its object or workflow detail page', () => {
    renderTarget(
      <ServiceTarget
        service="acme.Cart"
        serviceKey="customer.1"
        scope="east.1"
        serviceType="VirtualObject"
        links="service"
        variant="header"
      />,
    );
    expect(screen.getByRole('link').getAttribute('href')).toBe(
      '/services/acme.Cart',
    );
    expect(screen.getByText('customer.1').closest('a')).toBeNull();
  });

  it('links a Workflow identity and preserves an empty scope in its URL', () => {
    renderTarget(
      <ServiceTarget
        scope=""
        service="Checkout"
        serviceKey="order-1"
        handler="run"
        serviceType="workflow"
      />,
    );

    expect(screen.queryByText('SCOPE')).toBeNull();
    expect(
      screen
        .getAllByRole('link', {
          name: 'Open workflow run Checkout / order-1',
        })
        .at(0)
        ?.getAttribute('href'),
    ).toBe('/workflows/Checkout/order-1?scope=');
  });

  it('renders a handler-free Workflow header identity', () => {
    const { container } = renderTarget(
      <ServiceTarget
        scope="tenant-a"
        service="Checkout"
        serviceKey="order-1"
        serviceType="Workflow"
        showHandler={false}
        variant="header"
      />,
    );

    expect(
      screen
        .getAllByRole('link', {
          name: 'Open workflow run Checkout / order-1',
        })
        .at(0)
        ?.getAttribute('href'),
    ).toBe('/workflows/Checkout/order-1?scope=tenant-a');
    expect(container.querySelectorAll('[data-chip]')).toHaveLength(3);
    expect(
      screen.getByText('order-1').closest('[data-chip]')?.getAttribute('class'),
    ).not.toContain('calc(100%-var(--chip-slope))_100%');
    expect(screen.queryByRole('link', { name: /handler/i })).toBeNull();
  });

  it('keeps non-header targets compact without shrinking a standalone chip', () => {
    const { container, rerender } = renderTarget(
      <ServiceTarget
        scope="tenant-a"
        service="Greeter"
        handler="greet"
        showHandler={false}
        serviceType="Service"
      />,
    );

    expect(
      container.querySelector('[data-chip-group]')?.getAttribute('class'),
    ).toContain('[&_[data-chip]]:[--chip-height:1.5rem]');

    rerender(
      <MemoryRouter>
        <ServiceTarget
          service="Greeter"
          handler="greet"
          showHandler={false}
          serviceType="Service"
        />
      </MemoryRouter>,
    );

    expect(
      container.querySelector('[data-chip-group]')?.getAttribute('class'),
    ).toContain('[&_[data-chip]]:[--chip-height:1.5rem]');
  });

  it('fits a scoped keyed target into separate chips that shrink by priority', () => {
    const { container } = renderTarget(
      <ServiceTarget
        scope="tenant-a"
        service="Counter"
        serviceKey="0b8c2f9e-41b8-4d0e-9c55-6a2d1e7f3c19"
        handler="add"
        serviceType="VirtualObject"
        density="fit"
      />,
    );

    const group = container.querySelector('[data-chip-group]');
    expect(group?.getAttribute('class')).toContain('@container/chips');
    expect(screen.queryByText('SCOPE')).toBeNull();
    expect(screen.getByText('tenant-a').getAttribute('class')).toContain(
      '@max-[16rem]/chips:sr-only',
    );
    const chips = container.querySelectorAll('[data-chip]');
    expect(chips).toHaveLength(4);
    expect(chips[0]?.getAttribute('class')).toContain('flex-[0_40_auto]');
    expect(chips[1]?.getAttribute('class')).toContain('flex-[0_3_auto]');
    expect(chips[2]?.getAttribute('class')).toContain(
      '@max-[12rem]/chips:hidden',
    );
    expect(chips[2]?.getAttribute('class')).toContain(
      'min-w-[min(4.75rem,50%)]',
    );
    expect(chips[2]?.getAttribute('class')).toContain('flex-[0_10_auto]');
    expect(chips[3]?.getAttribute('class')).toContain('flex-[0_1_auto]');
    expect(
      screen.getByText('0b8c2f9e-41b8-4d0e-9c55-6a2d1e7f3').textContent,
    ).toBe('0b8c2f9e-41b8-4d0e-9c55-6a2d1e7f3');
    expect(screen.getByText('c19')).toBeTruthy();
    expect(screen.getByText('add()').getAttribute('class')).toContain(
      'text-muted',
    );
    expect(
      screen
        .getByRole('link', { name: 'Open Counter / add handler' })
        .getAttribute('href'),
    ).toBe('/services/Counter?handler=add');
    expect(container.querySelector('[data-target-link-chevron]')).toBeNull();
  });

  it('shows the full scoped identity and handler in a fit target tooltip', async () => {
    const user = userEvent.setup();
    renderTarget(
      <ServiceTarget
        scope="tenant-a"
        service="Counter"
        serviceKey="key-1234567890"
        handler="add"
        serviceType="virtual_object"
        density="fit"
      />,
    );

    await user.hover(screen.getByText('Counter'));
    const tooltip = within(await screen.findByRole('tooltip'));
    expect(tooltip.getByText('tenant-a')).toBeTruthy();
    expect(tooltip.getByText('Object key')).toBeTruthy();
    expect(tooltip.getByText('key-1234567890')).toBeTruthy();
    expect(tooltip.getByText('add()')).toBeTruthy();
  });

  it('keeps a short fit key at its own width instead of a minimum width', () => {
    const { container } = renderTarget(
      <ServiceTarget
        service="LightStore"
        serviceKey="cap"
        handler="reserve"
        serviceType="VirtualObject"
        density="fit"
      />,
    );

    const key = container.querySelectorAll('[data-chip]')[1];
    expect(key?.textContent).toBe('cap');
    expect(key?.getAttribute('class')).toContain('flex-none');
    expect(key?.getAttribute('class')).toContain('@max-[12rem]/chips:hidden');
    expect(key?.getAttribute('class')).not.toContain(
      'min-w-[min(4.75rem,50%)]',
    );
  });

  it('keeps the key visible in narrow fit targets without a handler', () => {
    const { container } = renderTarget(
      <ServiceTarget
        service="acme.Cart"
        serviceKey="case-1009"
        serviceType="VirtualObject"
        density="fit"
      />,
    );

    const chips = container.querySelectorAll('[data-chip]');
    expect(chips).toHaveLength(2);
    expect(screen.getByText('case-1009')).toBeTruthy();
    expect(chips[1]?.getAttribute('class')).not.toContain('chips:hidden');
  });

  it('fits a service-only target into one fading chip', () => {
    const { container } = renderTarget(
      <ServiceTarget
        service="Greeter"
        handler="greet"
        showHandler={false}
        serviceType="Service"
        density="fit"
      />,
    );

    expect(container.querySelectorAll('[data-chip]')).toHaveLength(1);
    expect(screen.getByText('Greeter').hasAttribute('data-chip-text')).toBe(
      true,
    );
  });

  it('keeps trailing content and end content in a fit target', () => {
    const { container, rerender } = renderTarget(
      <ServiceTarget
        service="Greeter"
        handler="greet"
        serviceType="Service"
        density="fit"
        endContent="end"
      >
        trailing
      </ServiceTarget>,
    );

    expect(container.querySelectorAll('[data-chip]')).toHaveLength(3);
    expect(screen.getByText('trailing')).toBeTruthy();
    expect(
      screen.getByText('end').hasAttribute('data-service-target-end-content'),
    ).toBe(true);

    rerender(
      <MemoryRouter>
        <ServiceTarget
          service="Greeter"
          handler="greet"
          serviceType="Service"
          density="fit"
          endContent="end"
        />
      </MemoryRouter>,
    );

    const chips = container.querySelectorAll('[data-chip]');
    expect(chips).toHaveLength(2);
    expect(chips[1]?.contains(screen.getByText('end'))).toBe(true);
  });

  it('aligns fit chips to the end when asked', () => {
    const { container, rerender } = renderTarget(
      <ServiceTarget service="Greeter" serviceType="Service" density="fit" />,
    );

    const group = () => container.querySelector('[data-chip-group]');
    expect(group()?.getAttribute('class')).not.toContain('justify-end');

    rerender(
      <MemoryRouter>
        <ServiceTarget
          service="Greeter"
          serviceType="Service"
          density="fit"
          fitAlign="end"
        />
      </MemoryRouter>,
    );

    expect(group()?.getAttribute('class')).toContain('justify-end');
  });

  it('renders trailing compatibility content in its own chip', () => {
    renderTarget(
      <ServiceTarget service="Greeter" handler="greet" serviceType="Service">
        trailing
      </ServiceTarget>,
    );

    expect(screen.getByText('trailing')).toBeTruthy();
  });
});

describe('Target', () => {
  beforeEach(() => {
    serviceCatalog.clear();
  });

  it('parses a legacy target while preserving slashes in the service key', () => {
    expect(parseTarget('Counter/customer/eu/add')).toEqual({
      service: 'Counter',
      serviceKey: 'customer/eu',
      handler: 'add',
    });
  });

  it('matches the legacy props and resolves the keyed entity from the catalog', () => {
    serviceCatalog.set('Counter', { ty: 'VirtualObject' });
    const { container } = renderTarget(
      <Target
        target="Counter/customer/eu/add"
        showHandler={false}
        className="legacy-target"
      />,
    );

    expect(
      screen
        .getAllByRole('link', {
          name: 'Open Virtual Object Counter / customer/eu',
        })
        .at(0)
        ?.getAttribute('href'),
    ).toBe('/virtual-objects/Counter/customer%2Feu');
    expect(
      screen.queryByRole('link', { name: 'Open Counter / add handler' }),
    ).toBeNull();
    expect(
      container.querySelector('[data-service-target]')?.getAttribute('class'),
    ).toContain('legacy-target');
  });

  it('renders nothing for an empty legacy target', () => {
    const { container } = renderTarget(<Target />);
    expect(container.firstChild).toBeNull();
  });

  it('forwards compact density to a parsed legacy target', () => {
    const { container } = renderTarget(
      <Target target="Counter/customer-1/add" density="compact" />,
    );

    expect(
      container.querySelector('[data-chip-group]')?.getAttribute('class'),
    ).toContain('[&_[data-chip]]:[--chip-height:1.5rem]');
  });
});
