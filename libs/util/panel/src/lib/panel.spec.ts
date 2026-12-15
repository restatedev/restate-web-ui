import { clearPlaygroundHandler, panelHref, serviceHref } from './panel';

describe('panelHref', () => {
  it('adds the handler as a query param', () => {
    expect(panelHref({ playground: 'Cart', handler: 'add' })).toBe(
      '?servicePlayground=Cart&playgroundHandler=add',
    );
    expect(panelHref({ playground: 'Cart' })).toBe('?servicePlayground=Cart');
  });
});

describe('clearPlaygroundHandler', () => {
  it('removes only the playground handler', () => {
    expect(
      clearPlaygroundHandler(
        new URLSearchParams(
          'servicePlayground=Cart&playgroundHandler=add&panel=servicePlayground',
        ),
      ).toString(),
    ).toBe('servicePlayground=Cart&panel=servicePlayground');
  });
});

describe('serviceHref', () => {
  it('links to a route of the service', () => {
    expect(serviceHref('/ui', { service: 'Cart' })).toBe('/ui/services/Cart');
    expect(serviceHref('/ui', { service: 'Cart', handler: 'add' })).toBe(
      '/ui/services/Cart?handler=add',
    );
    expect(serviceHref('/ui', { service: 'Cart', tag: 'canary' })).toBe(
      '/ui/services/Cart?tag=canary',
    );
  });
});
