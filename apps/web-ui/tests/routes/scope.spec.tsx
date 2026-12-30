import { waitFor } from '@testing-library/react';
import { createMemoryRouter, type LoaderFunction } from 'react-router';
import { clientLoader } from '../../app/routes/scope';

const FILTER = `filter_scope=${encodeURIComponent('{"operation":"EQUALS","value":"acme.eu"}')}`;

async function open(address: string) {
  const router = createMemoryRouter(
    [
      {
        path: '/scopes/:scope',
        loader: clientLoader as LoaderFunction,
        children: [{ path: '*', element: null }],
      },
      { path: '*', element: null },
    ],
    { basename: '/ui', initialEntries: [`/ui${address}`] },
  );
  try {
    await waitFor(() => expect(router.state.initialized).toBe(true));
    const { pathname, search } = router.state.location;
    return `${pathname}${search}`;
  } finally {
    router.dispose();
  }
}

afterEach(() => localStorage.clear());

describe('a scoped address with the flag off', () => {
  it.each([
    ['', `/ui?${FILTER}`],
    ['/invocations?q=1', `/ui/invocations?q=1&${FILTER}`],
    ['/invocations/inv_1', `/ui/invocations/inv_1?${FILTER}`],
    [
      '/virtual-objects/acme.Cart/a%2Fb?tab=state',
      `/ui/virtual-objects/acme.Cart/a%2Fb?tab=state&scope=acme.eu&${FILTER}`,
    ],
    [
      '/workflows/acme.Signup/run.1',
      `/ui/workflows/acme.Signup/run.1?scope=acme.eu&${FILTER}`,
    ],
    [
      '/workflows/acme.Signup/run.1?scope=globex',
      `/ui/workflows/acme.Signup/run.1?scope=globex&${FILTER}`,
    ],
  ])('leaves the scoped path: %j', async (page, expected) => {
    expect(await open(`/scopes/acme.eu${page}`)).toBe(expected);
  });
});

it('stays inside the scope with the flag on', async () => {
  localStorage.setItem('FEATURE_SCOPE_SWITCHER', 'true');
  expect(await open('/scopes/acme.eu/workflows/acme.Signup/run.1')).toBe(
    '/ui/scopes/acme.eu/workflows/acme.Signup/run.1',
  );
});
