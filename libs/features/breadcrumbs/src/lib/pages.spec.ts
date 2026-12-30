import { computeTrail } from '@restate/ui-breadcrumbs';
import { createBreadcrumbPages } from './pages';

function labels(pathname: string, patternPrefix?: string, search?: string) {
  return computeTrail({
    pages: createBreadcrumbPages({ patternPrefix }),
    pathname,
    search,
  }).map(({ label, href }) => ({ label, href }));
}

describe('breadcrumb pages', () => {
  it('puts Invocations above an invocation', () => {
    expect(labels('/invocations/inv_1')).toEqual([
      { label: 'Invocations', href: '/invocations' },
      { label: 'inv_1', href: '/invocations/inv_1' },
    ]);
  });

  it('keeps the scoped object link when following a call to another invocation', () => {
    const pages = createBreadcrumbPages();
    const object = computeTrail({
      pages,
      pathname: '/virtual-objects/Cart/customer%2F3',
      search: '?scope=shop',
    });
    const first = computeTrail({
      pages,
      pathname: '/invocations/inv_1',
      prevTrail: object,
    });
    const second = computeTrail({
      pages,
      pathname: '/invocations/inv_2',
      prevTrail: first,
    });
    expect(second.map(({ label, href }) => ({ label, href }))).toEqual([
      { label: 'Virtual Objects', href: '/virtual-objects' },
      {
        label: 'Scope shop · Cart / customer/3',
        href: '/virtual-objects/Cart/customer%2F3?scope=shop',
      },
      { label: 'inv_2', href: '/invocations/inv_2' },
    ]);
  });

  it('puts Virtual Objects above one Virtual Object', () => {
    expect(
      labels('/virtual-objects/Counter/user-1', undefined, '?scope=tenant-a'),
    ).toEqual([
      { label: 'Virtual Objects', href: '/virtual-objects' },
      {
        label: 'Scope tenant-a · Counter / user-1',
        href: '/virtual-objects/Counter/user-1?scope=tenant-a',
      },
    ]);
  });

  it.each(['virtual-objects', 'workflows'])(
    'keeps the copyable %s identity decoded and the link encoded',
    (resource) => {
      const path = '/' + resource + '/Cart%20Shop/customer%2F3%20%23%D0%B0%25';
      expect(labels(path, undefined, '?scope=tenant+a').at(-1)).toEqual({
        label: 'Scope tenant a · Cart Shop / customer/3 #а%',
        href: path + '?scope=tenant+a',
      });
    },
  );

  it.each(['virtual-objects', 'workflows'])(
    'names the scope of a path-only %s address',
    (resource) => {
      const label = (prefix: string, search = '') =>
        labels(`${prefix}/${resource}/acme.Cart/cart.1`, prefix, search).at(-1)
          ?.label;
      expect(label('/scopes/acme.eu')).toBe(
        'Scope acme.eu · acme.Cart / cart.1',
      );
      expect(label('/scopes/acme.eu', '?scope=globex')).toBe(
        'Scope globex · acme.Cart / cart.1',
      );
      expect(label('')).toBe('acme.Cart / cart.1');
    },
  );

  it('keeps the VQueue list above a VQueue details page', () => {
    expect(labels('/flow-control/vqueues/vq_orders')).toEqual([
      { label: 'VQueues', href: '/flow-control/vqueues' },
      { label: 'vq_orders', href: '/flow-control/vqueues/vq_orders' },
    ]);
  });

  it('resolves the list inside a Cloud environment', () => {
    expect(
      labels(
        '/accounts/acc_1/environments/env_1/services/Greeter',
        '/accounts/:accountId/environments/:environmentId',
      ),
    ).toEqual([
      {
        label: 'Services',
        href: '/accounts/acc_1/environments/env_1/services',
      },
      {
        label: 'Greeter',
        href: '/accounts/acc_1/environments/env_1/services/Greeter',
      },
    ]);
  });

  it.each(['acme', 'acme team', '東京', 'dev+test@example.com'])(
    'resolves invocation breadcrumbs for tenant %s',
    (scope) => {
      const prefix = '/tenants/' + encodeURIComponent(scope);
      const list = prefix + '/invocations';
      expect(labels(list + '/inv_1', prefix)).toEqual([
        { label: 'Invocations', href: list },
        { label: 'inv_1', href: list + '/inv_1' },
      ]);
    },
  );
});
