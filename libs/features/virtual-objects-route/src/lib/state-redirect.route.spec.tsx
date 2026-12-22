import { StateMovedNotice } from '@restate/features-state-object-route';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { stateRedirect } from './state-redirect.route';

const { services } = vi.hoisted(() => ({
  services: { current: [] as { name: string; ty: string }[] },
}));

vi.mock('@restate/data-access-admin-api-hooks', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useServiceCatalog: () => ({
    data: new Map(services.current.map((service) => [service.name, service])),
    isPending: false,
  }),
}));
vi.mock('@restate/features-restate-context', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useRestateContext: () => ({ baseUrl: '/env' }),
}));

function Location() {
  const { pathname, search } = useLocation();
  return <p>{decodeURIComponent(`${pathname}${search}`)}</p>;
}

function redirect(from: string) {
  render(
    <MemoryRouter initialEntries={[from]}>
      <Routes>
        <Route path="/state" element={<stateRedirect.Component />} />
        <Route
          path="/state/:virtualObject"
          element={<stateRedirect.Component />}
        />
        <Route path="*" element={<Location />} />
      </Routes>
    </MemoryRouter>,
  );
  return screen.getByRole('paragraph').textContent;
}

describe('stateRedirect', () => {
  beforeEach(() => {
    services.current = [
      { name: 'acme.Cart', ty: 'VirtualObject' },
      { name: 'acme.Signup', ty: 'Workflow' },
      { name: 'Mailer', ty: 'Service' },
    ];
  });

  it('opens the list of the kind of service', () => {
    expect(redirect('/state/acme.Cart')).toBe(
      '/env/virtual-objects?service=acme.Cart',
    );
  });

  it('opens Workflows for a Workflow and keeps the filters', () => {
    const filter = '{"operation":"EQUALS","value":"done"}';

    expect(
      redirect(
        `/state/acme.Signup?filter_step=${encodeURIComponent(filter)}&column=step`,
      ),
    ).toBe(`/env/workflows?filter_state.step=${filter}&service=acme.Signup`);
  });

  it('opens Virtual Objects for the State page without a service', () => {
    expect(redirect('/state')).toBe('/env/virtual-objects');
  });

  it('opens Workflows when no service is a Virtual Object', () => {
    services.current = [{ name: 'acme.Signup', ty: 'Workflow' }];

    expect(redirect('/state')).toBe('/env/workflows');
  });

  it('tells people who come from the State page where it went', () => {
    render(
      <MemoryRouter initialEntries={['/state/acme.Cart']}>
        <Routes>
          <Route
            path="/state/:virtualObject"
            element={<stateRedirect.Component />}
          />
          <Route
            path="*"
            element={
              <>
                <StateMovedNotice />
                <Location />
              </>
            }
          />
        </Routes>
      </MemoryRouter>,
    );

    expect(
      screen.getByText(/The State page is now part of Virtual Objects/),
    ).toBeTruthy();
  });

  it('shows no notice on a normal visit', () => {
    render(
      <MemoryRouter initialEntries={['/env/virtual-objects']}>
        <StateMovedNotice />
      </MemoryRouter>,
    );

    expect(screen.queryByText(/The State page/)).toBeNull();
  });
});
