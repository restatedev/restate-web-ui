import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { ReactNode, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RestateError } from '@restate/util-errors';
import {
  RegisterDeploymentDialog,
  TriggerRegisterDeploymentDialog,
  UpdateDeploymentDialog,
} from './Dialog';

const toHttp = vi.fn(
  (name: string, url?: string, mode?: string) =>
    `https://tunnel.example:9080/env/${name}/${mode === 'in-process' ? 'http/in-process/9080/' : `http/${url}`}`,
);
const register = vi.fn();
const registration: { error: Error | null } = { error: null };
const registerOptions = vi.fn();
const update = vi.fn();
const updateOptions = vi.fn();
const deployments = new Map<string, { id: string; uri: string }>();
const fromHttp = (url?: string) =>
  url?.startsWith('https://tunnel.example:9080/env/')
    ? { name: url.split('/')[4] ?? '', tunnelUrl: '' }
    : undefined;
const host: {
  OnboardingGuide?: (props: { stage: string; endpoint?: string }) => ReactNode;
  isTunnelEnabled: boolean;
  supportsDeploymentTags?: boolean;
} = { isTunnelEnabled: true };

vi.mock('@restate/features-restate-context', async (importOriginal) => ({
  ...(await importOriginal<
    typeof import('@restate/features-restate-context')
  >()),
  useRestateContext: () => ({
    tunnel: host.isTunnelEnabled
      ? { isEnabled: true, toHttp, fromHttp }
      : undefined,
    OnboardingGuide: host.OnboardingGuide,
    supportsDeploymentTags: host.supportsDeploymentTags,
  }),
}));

vi.mock('@restate/data-access-admin-api-hooks', async (importOriginal) => ({
  ...(await importOriginal<
    typeof import('@restate/data-access-admin-api-hooks')
  >()),
  useListDeployments: () => ({
    data: { deployments },
    refetch: vi.fn(),
  }),
  useRegisterDeployment: (options: unknown) => {
    registerOptions(options);
    const [error, setError] = useState<Error | null>(null);
    return {
      mutate: (variables: unknown) => {
        register(variables);
        setError(registration.error);
      },
      reset: () => setError(null),
      isPending: false,
      error,
    };
  },
  useUpdateDeployment: (_deployment: string, options: unknown) => {
    updateOptions(options);
    return {
      mutate: update,
      reset: vi.fn(),
      isPending: false,
      error: null,
    };
  },
}));

afterEach(() => {
  cleanup();
  register.mockClear();
  registration.error = null;
  registerOptions.mockClear();
  update.mockClear();
  updateOptions.mockClear();
  deployments.clear();
  toHttp.mockClear();
  host.OnboardingGuide = undefined;
  host.isTunnelEnabled = true;
  host.supportsDeploymentTags = undefined;
});

function open(
  search: string,
  dialog: ReactNode = <RegisterDeploymentDialog />,
) {
  const router = createMemoryRouter([{ path: '*', element: dialog }], {
    initialEntries: [`/${search}`],
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return userEvent.setup();
}

describe('RegisterDeploymentDialog', () => {
  it('opens in connected-service mode for a connect:// prefill and registers the constant tail', async () => {
    const user = open('?register-deployment=connect://greeter-v1');

    const name = await screen.findByPlaceholderText('Deployment name');
    expect(name).toHaveValue('greeter-v1');
    expect(name).toHaveFocus();
    expect(
      screen.getByRole('radio', { name: 'Connected service' }),
    ).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Tunnel' })).not.toBeChecked();
    expect(screen.getByPlaceholderText(/Destination/)).not.toBeRequired();
    expect(screen.getAllByText('Connected service').length).toBeGreaterThan(0);

    await user.click(screen.getByRole('button', { name: /Next/ }));

    expect(toHttp).toHaveBeenLastCalledWith(
      'greeter-v1',
      undefined,
      'in-process',
    );
    expect(register).toHaveBeenCalledWith({
      body: expect.objectContaining({
        uri: 'https://tunnel.example:9080/env/greeter-v1/http/in-process/9080/',
        use_http_11: false,
        dry_run: true,
      }),
    });
  });

  it('opens in tunnel mode for a tunnel:// prefill and keeps the destination', async () => {
    const user = open('?register-deployment=tunnel://my-tunnel');

    expect(await screen.findByRole('radio', { name: 'Tunnel' })).toBeChecked();
    expect(
      screen.getByRole('radio', { name: 'Connected service' }),
    ).not.toBeChecked();
    expect(screen.getByPlaceholderText('Deployment name')).toHaveValue(
      'my-tunnel',
    );
    const destination = screen.getByPlaceholderText(/Destination/);
    expect(destination).toBeRequired();
    await user.type(destination, 'http://localhost:9080');
    await user.click(screen.getByRole('button', { name: /Next/ }));

    expect(register).toHaveBeenCalledWith({
      body: expect.objectContaining({
        uri: 'https://tunnel.example:9080/env/my-tunnel/http/http://localhost:9080',
      }),
    });
  });

  it('switches to connected-service mode when connect:// is typed in the endpoint field', async () => {
    const user = open('?register-deployment=true');

    await user.type(
      await screen.findByPlaceholderText('http://localhost:9080'),
      'connect://greeter',
    );

    expect(screen.getByPlaceholderText('Deployment name')).toHaveValue(
      'greeter',
    );
    expect(
      screen.getByRole('radio', { name: 'Connected service' }),
    ).toBeChecked();
  });

  it('asks only for the deployment name when Connected service is picked', async () => {
    const user = open('?register-deployment=true');

    await user.click(
      await screen.findByRole('radio', { name: 'Connected service' }),
    );
    await user.type(
      screen.getByPlaceholderText('Deployment name'),
      'greeter-v1',
    );
    expect(screen.getByPlaceholderText(/Destination/)).not.toBeRequired();
    await user.click(screen.getByRole('button', { name: /Next/ }));

    expect(register).toHaveBeenCalledWith({
      body: expect.objectContaining({
        uri: 'https://tunnel.example:9080/env/greeter-v1/http/in-process/9080/',
      }),
    });
  });

  it('asks for a destination when Tunnel is picked', async () => {
    const user = open('?register-deployment=true');

    await user.click(await screen.findByRole('radio', { name: 'Tunnel' }));
    await user.type(
      screen.getByPlaceholderText('Deployment name'),
      'my-tunnel',
    );
    const destination = screen.getByPlaceholderText(/Destination/);
    expect(destination).toBeRequired();
    await user.type(destination, 'http://localhost:9080');
    await user.click(screen.getByRole('button', { name: /Next/ }));

    expect(register).toHaveBeenCalledWith({
      body: expect.objectContaining({
        uri: 'https://tunnel.example:9080/env/my-tunnel/http/http://localhost:9080',
      }),
    });
  });

  it('hands the connected-service setup to the host with the typed name', async () => {
    host.OnboardingGuide = ({ stage, endpoint }) => (
      <div data-testid={stage}>{endpoint}</div>
    );
    const user = open('?register-deployment=connect://greeter-v1');

    expect(
      await screen.findByTestId('view-template-connect'),
    ).toHaveTextContent('greeter-v1');
    expect(screen.getByRole('button', { name: /Expand/ })).toBeInTheDocument();
    await user.type(screen.getByPlaceholderText('Deployment name'), '-eu');
    expect(screen.getByTestId('view-template-connect')).toHaveTextContent(
      'greeter-v1-eu',
    );
  });

  it('registers with a valid deployment tag only on servers that support tags', async () => {
    host.supportsDeploymentTags = true;
    deployments.set('dp_1', { id: 'dp_1', uri: 'http://localhost:9080/' });
    const user = open('?register-deployment=http://localhost:9080');

    const tag = await screen.findByRole('textbox', { name: 'Deployment tag' });
    expect(
      screen.getByText('Override existing deployment'),
    ).toBeInTheDocument();
    await user.type(tag, 'bad/tag');
    await user.click(screen.getByRole('button', { name: /Next/ }));
    expect(register).not.toHaveBeenCalled();
    expect(
      screen.getByText(/Use 1 to 63 letters, digits, dots/),
    ).toBeInTheDocument();

    await user.clear(tag);
    await user.type(tag, 'canary');
    expect(screen.queryByText('Override existing deployment')).toBeNull();
    expect(screen.getByText(/routes the tag to that deployment/)).toBeVisible();
    await user.click(screen.getByRole('button', { name: /Next/ }));

    expect(register).toHaveBeenCalledWith({
      body: expect.objectContaining({
        uri: 'http://localhost:9080',
        tag: 'canary',
        force: false,
        dry_run: true,
      }),
    });
  });

  it('hides the deployment tag on servers without tags', async () => {
    const user = open('?register-deployment=http://localhost:9080');

    await screen.findByPlaceholderText('http://localhost:9080');
    expect(
      screen.queryByRole('textbox', { name: 'Deployment tag' }),
    ).toBeNull();
    await user.click(screen.getByRole('button', { name: /Next/ }));

    expect(register).toHaveBeenCalledWith({
      body: expect.not.objectContaining({ tag: expect.anything() }),
    });
  });

  it('ignores a connect:// prefill when the host has no tunnels', async () => {
    host.isTunnelEnabled = false;
    open('?register-deployment=connect://greeter-v1');

    expect(
      await screen.findByPlaceholderText('http://localhost:9080'),
    ).toHaveValue('');
    expect(screen.getByPlaceholderText('Deployment name')).toHaveValue('');
    expect(screen.queryByText(/Connect your service/)).toBeNull();
  });

  it('keeps a typed connect:// as the endpoint when the host has no tunnels', async () => {
    host.isTunnelEnabled = false;
    const user = open('?register-deployment=true');

    const endpoint = await screen.findByPlaceholderText(
      'http://localhost:9080',
    );
    await user.type(endpoint, 'connect://greeter');

    expect(endpoint).toHaveValue('connect://greeter');
    expect(screen.getByPlaceholderText('Deployment name')).toHaveValue('');
  });

  it.each([
    { endpoint: 'http://localhost:9080', retryWithHttp1: true },
    { endpoint: 'connect://greeter-v1', retryWithHttp1: false },
  ])(
    'sets retryWithHttp1 to $retryWithHttp1 for a $endpoint dry run',
    async ({ endpoint, retryWithHttp1 }) => {
      const user = open(`?register-deployment=${endpoint}`);

      await user.click(await screen.findByRole('button', { name: /Next/ }));

      expect(register).toHaveBeenCalledWith({
        body: expect.objectContaining({ dry_run: true }),
      });
      expect(registerOptions).toHaveBeenLastCalledWith(
        expect.objectContaining({ retryWithHttp1 }),
      );
    },
  );

  it('opens on Connected service with an empty name for a bare connect:// prefill', async () => {
    open('?register-deployment=connect://');

    const name = await screen.findByPlaceholderText('Deployment name');
    expect(name).toHaveValue('');
    expect(name).toHaveFocus();
    expect(
      screen.getByRole('radio', { name: 'Connected service' }),
    ).toBeChecked();
  });

  it('explains a META0003 for a connected service and folds the raw error away', async () => {
    registration.error = new RestateError(
      "[META0003] got status code '503 Service Unavailable'. Body: Tunnel unavailable",
      'META0003',
    );
    const user = open('?register-deployment=connect://greeter-v1');

    await user.click(await screen.findByRole('button', { name: /Next/ }));

    expect(
      screen.getByText(/No service is connected as greeter-v1 yet/),
    ).toBeVisible();
    expect(screen.getByText('Connected as "greeter-v1"')).toBeVisible();
    expect(screen.getByText(/then click Next again/)).toBeVisible();
    const raw = screen.getByText(/Body: Tunnel unavailable/);
    expect(raw).not.toBeVisible();

    await user.click(screen.getByRole('button', { name: /Error details/ }));

    expect(raw).toBeVisible();
  });

  it('keeps the raw META0003 banner for an HTTP endpoint', async () => {
    registration.error = new RestateError(
      "[META0003] error when calling 'http://localhost:9080/discover': Connection refused",
      'META0003',
    );
    const user = open('?register-deployment=http://localhost:9080');

    await user.click(await screen.findByRole('button', { name: /Next/ }));

    expect(
      screen.getByText(
        'Cannot reach the service endpoint to execute discovery',
      ),
    ).toBeVisible();
    expect(screen.getByText(/Connection refused/)).toBeVisible();
    expect(screen.queryByText(/No service is connected/)).toBeNull();
    expect(screen.queryByRole('button', { name: /Error details/ })).toBeNull();
  });

  it('keeps the raw banner for other errors of a connected service', async () => {
    registration.error = new RestateError(
      '[META0013] received a bad response from the SDK',
      'META0013',
    );
    const user = open('?register-deployment=connect://greeter-v1');

    await user.click(await screen.findByRole('button', { name: /Next/ }));

    expect(
      screen.getByText(/received a bad response from the SDK/),
    ).toBeVisible();
    expect(screen.queryByText(/No service is connected/)).toBeNull();
  });
});

describe('UpdateDeploymentDialog', () => {
  it.each([
    {
      saved: 'an HTTP deployment',
      uri: 'http://localhost:9081/',
      retryWithHttp1: true,
    },
    {
      saved: 'a connected service',
      uri: 'https://tunnel.example:9080/env/greeter-v1/http/in-process/9080/',
      retryWithHttp1: false,
    },
  ])(
    'sets retryWithHttp1 to $retryWithHttp1 when updating $saved',
    async ({ uri, retryWithHttp1 }) => {
      deployments.set('dp_1', { id: 'dp_1', uri });
      const user = open('?update-deployment=dp_1', <UpdateDeploymentDialog />);

      await user.click(await screen.findByRole('button', { name: /Next/ }));

      expect(update).toHaveBeenCalledWith({
        body: expect.objectContaining({ use_http_11: false, dry_run: true }),
      });
      expect(updateOptions).toHaveBeenLastCalledWith(
        expect.objectContaining({ retryWithHttp1 }),
      );
    },
  );
});

describe('TriggerRegisterDeploymentDialog', () => {
  it('prefills the endpoint it is given', async () => {
    const router = createMemoryRouter(
      [
        {
          path: '*',
          element: (
            <TriggerRegisterDeploymentDialog endpoint="connect://">
              Connect your service
            </TriggerRegisterDeploymentDialog>
          ),
        },
      ],
      { initialEntries: ['/overview'] },
    );
    render(
      <QueryClientProvider client={new QueryClient()}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );

    expect(
      await screen.findByRole('link', { name: /Connect your service/ }),
    ).toHaveAttribute(
      'href',
      expect.stringMatching(/register-deployment=connect(:|%3A)(\/|%2F){2}$/),
    );
  });
});
