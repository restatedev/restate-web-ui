import { getStateServiceHref } from './stateServices';

describe('getStateServiceHref', () => {
  const searchParams = new URLSearchParams(
    'sysFilter_service_key=abc&filter_name=x&column=key',
  );

  it('drops filters when switching to another service', () => {
    expect(
      getStateServiceHref({
        baseUrl: '/ui',
        service: 'Cart',
        searchParams,
        currentService: 'Checkout',
      }),
    ).toBe('/ui/state/Cart?column=key');
  });

  it('keeps filters on the current service', () => {
    expect(
      getStateServiceHref({
        baseUrl: '/ui',
        service: 'Checkout',
        searchParams,
        currentService: 'Checkout',
      }),
    ).toBe(
      '/ui/state/Checkout?sysFilter_service_key=abc&filter_name=x&column=key',
    );
  });
});
