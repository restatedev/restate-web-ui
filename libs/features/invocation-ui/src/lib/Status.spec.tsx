import userEvent from '@testing-library/user-event';
import type { Invocation, Service } from '@restate/data-access-admin-api-spec';
import {
  fireEvent,
  render as renderComponent,
  screen,
} from '@testing-library/react';
import type { ReactElement } from 'react';
import { MemoryRouter } from 'react-router';
import { Status } from './Status';

function render(ui: ReactElement) {
  return renderComponent(ui, { wrapper: MemoryRouter });
}

const apiHooks = vi.hoisted(() => ({
  useGetPausedError: vi.fn(),
  useGetTransientError: vi.fn(),
  useListServices: vi.fn(),
  useDeploymentDetails: vi.fn(),
}));

vi.mock('@restate/data-access-admin-api-hooks', async (importOriginal) => ({
  ...(await importOriginal<
    typeof import('@restate/data-access-admin-api-hooks')
  >()),
  useGetPausedError: apiHooks.useGetPausedError,
  useGetTransientError: apiHooks.useGetTransientError,
  useListServices: apiHooks.useListServices,
  useDeploymentDetails: apiHooks.useDeploymentDetails,
}));

interface ErrorQueryResult {
  data?: {
    message?: string;
    relatedRestateErrorCode?: string;
    relatedCommandIndex?: number;
    relatedCommandType?: string;
    stack?: string;
    pausedAt?: string;
  };
  error: Error | null;
  isPending: boolean;
}

type LazyErrorKind = 'paused' | 'transient';

let pausedResult: ErrorQueryResult;
let transientResult: ErrorQueryResult;

function invocation(kind: LazyErrorKind): Invocation {
  return {
    id: `inv-${kind}`,
    status: kind === 'paused' ? 'paused' : 'backing-off',
    isRetrying: kind === 'transient',
    retry_count: 3,
  } as Invocation;
}

function renderStatus(kind: LazyErrorKind) {
  return render(<Status invocation={invocation(kind)} timeline={false} />);
}

function triggerName(kind: LazyErrorKind) {
  return kind === 'paused' ? /after…/ : /3rd attempt/;
}

function setResult(kind: LazyErrorKind, result: ErrorQueryResult) {
  if (kind === 'paused') {
    pausedResult = result;
  } else {
    transientResult = result;
  }
}

let services: Map<string, Service>;

function payments(
  retryPolicy: Service['retry_policy'],
  handlerPolicy: NonNullable<Service['handlers'][number]['retry_policy']> = {},
) {
  return new Map([
    [
      'Payments',
      {
        name: 'Payments',
        retry_policy: retryPolicy,
        handlers: [{ name: 'charge', retry_policy: handlerPolicy }],
      } as unknown as Service,
    ],
  ]);
}

const DEFAULT_POLICY = {
  initial_interval: '500ms',
  exponentiation_factor: 2,
  max_attempts: 70,
  max_interval: '1m',
  on_max_attempts: 'Pause',
} as const;

let deploymentResult: {
  data?: { services: Service[] };
  isPending: boolean;
  isError: boolean;
};

beforeEach(() => {
  apiHooks.useGetPausedError.mockClear();
  apiHooks.useGetTransientError.mockClear();
  services = new Map();
  apiHooks.useListServices.mockImplementation(() => ({ data: services }));
  deploymentResult = { data: undefined, isPending: false, isError: true };
  apiHooks.useDeploymentDetails.mockImplementation(
    (_deployment: string, options?: { enabled?: boolean }) =>
      options?.enabled === false
        ? { data: undefined, isPending: true, isError: false }
        : deploymentResult,
  );
  pausedResult = { data: undefined, error: null, isPending: false };
  transientResult = { data: undefined, error: null, isPending: false };
  apiHooks.useGetPausedError.mockImplementation(
    (_invocationId: string, options?: { enabled?: boolean }) =>
      options?.enabled
        ? pausedResult
        : { data: undefined, error: null, isPending: true },
  );
  apiHooks.useGetTransientError.mockImplementation(
    (_invocationId: string, options?: { enabled?: boolean }) =>
      options?.enabled
        ? transientResult
        : { data: undefined, error: null, isPending: true },
  );
});

it('creates no paused or transient error observers before opening a popover', () => {
  render(
    <>
      <Status invocation={invocation('paused')} timeline={false} />
      <Status invocation={invocation('transient')} timeline={false} />
    </>,
  );

  expect(apiHooks.useGetPausedError).not.toHaveBeenCalled();
  expect(apiHooks.useGetTransientError).not.toHaveBeenCalled();
});

it('resets the popover when a slot changes between lazy and inline failures', async () => {
  setResult('transient', {
    data: { message: 'Previous error' },
    error: null,
    isPending: false,
  });
  const { rerender } = renderStatus('transient');
  const trigger = () =>
    screen.getByRole('button', { name: triggerName('transient') });
  fireEvent.click(trigger());
  expect(await screen.findByText('Previous error')).toBeTruthy();
  rerender(
    <Status
      invocation={{
        ...invocation('transient'),
        id: 'inv-inline',
        last_failure: 'Inline error',
      }}
      timeline={false}
    />,
  );
  expect(screen.queryByText('Previous error')).toBeNull();
  expect(trigger().getAttribute('aria-expanded')).toBe('false');
  fireEvent.click(trigger());
  expect(await screen.findByText('Inline error')).toBeTruthy();
  rerender(<Status invocation={invocation('transient')} timeline={false} />);
  expect(screen.queryByText('Inline error')).toBeNull();
  expect(trigger().getAttribute('aria-expanded')).toBe('false');
});

it('keeps succeeded badge spacing unchanged by retained awaiting metadata', () => {
  const completed = {
    id: 'inv-completed',
    status: 'succeeded',
    isRetrying: false,
  } as Invocation;
  const { rerender } = render(
    <Status invocation={completed} timeline={false} />,
  );
  const badgeClassName = screen.getByText('Succeeded').className;

  rerender(
    <Status
      invocation={{
        ...completed,
        last_awaiting_on_future_json: { Single: { CompletionId: 1 } },
        suspended_waiting_future_json: { Single: { CompletionId: 2 } },
      }}
      timeline={false}
    />,
  );

  expect(screen.getByText('Succeeded').className).toBe(badgeClassName);
});

describe.each<LazyErrorKind>(['paused', 'transient'])(
  '%s error popover',
  (kind) => {
    const query =
      kind === 'paused'
        ? apiHooks.useGetPausedError
        : apiHooks.useGetTransientError;

    it('shows cached data while refreshing it and disables the query on close', async () => {
      const user = userEvent.setup();
      query.mockReturnValue({
        data: { message: 'Cached failure' },
        error: null,
        isPending: false,
        isFetching: true,
      });
      renderStatus(kind);
      const trigger = screen.getByRole('button', { name: triggerName(kind) });
      expect(query).not.toHaveBeenCalled();

      await user.click(trigger);
      expect(await screen.findByText('Cached failure')).toBeTruthy();
      expect(query).toHaveBeenLastCalledWith(
        `inv-${kind}`,
        expect.objectContaining({
          enabled: true,
          staleTime: 0,
          refetchOnMount: true,
        }),
      );

      await user.keyboard('{Escape}');
      expect(query).toHaveBeenLastCalledWith(
        `inv-${kind}`,
        expect.objectContaining({ enabled: false }),
      );
      await user.click(trigger);
      expect(query).toHaveBeenLastCalledWith(
        `inv-${kind}`,
        expect.objectContaining({ enabled: true }),
      );
    });

    it('discards the open popover and observer when the row changes identity', async () => {
      setResult(kind, {
        data: { message: 'First failure' },
        error: null,
        isPending: false,
      });
      const { rerender } = renderStatus(kind);
      fireEvent.click(screen.getByRole('button', { name: triggerName(kind) }));
      expect(await screen.findByText('First failure')).toBeTruthy();

      query.mockClear();
      rerender(
        <Status
          invocation={{ ...invocation(kind), id: 'inv-next' }}
          timeline={false}
        />,
      );
      expect(screen.queryByText('First failure')).toBeNull();
      expect(query).not.toHaveBeenCalled();
      const trigger = screen.getByRole('button', { name: triggerName(kind) });
      expect(trigger.getAttribute('aria-expanded')).toBe('false');

      setResult(kind, {
        data: { message: 'Second failure' },
        error: null,
        isPending: false,
      });
      fireEvent.click(trigger);
      expect(await screen.findByText('Second failure')).toBeTruthy();
      expect(query).toHaveBeenLastCalledWith(
        'inv-next',
        expect.objectContaining({ enabled: true }),
      );
    });

    it('shows a loading state while the request is pending', async () => {
      setResult(kind, { data: undefined, error: null, isPending: true });
      renderStatus(kind);

      fireEvent.click(screen.getByRole('button', { name: triggerName(kind) }));

      expect(
        await screen.findByText(
          kind === 'paused' ? 'Loading paused error…' : 'Loading last failure…',
        ),
      ).toBeTruthy();
    });

    it('shows an empty state when no error was recorded', async () => {
      setResult(kind, { data: undefined, error: null, isPending: false });
      renderStatus(kind);

      fireEvent.click(screen.getByRole('button', { name: triggerName(kind) }));

      expect(
        await screen.findByText(
          kind === 'paused'
            ? 'No paused error was recorded.'
            : 'No transient error was recorded.',
        ),
      ).toBeTruthy();
    });

    it('shows the API failure when the request fails', async () => {
      setResult(kind, {
        data: undefined,
        error: new Error(`Could not load ${kind} error`),
        isPending: false,
      });
      renderStatus(kind);

      fireEvent.click(screen.getByRole('button', { name: triggerName(kind) }));

      expect(
        await screen.findByText(`Could not load ${kind} error`),
      ).toBeTruthy();
    });

    it('shows the invocation error returned by the request', async () => {
      setResult(kind, {
        data: { message: `${kind} invocation error` },
        error: null,
        isPending: false,
      });
      renderStatus(kind);

      fireEvent.click(screen.getByRole('button', { name: triggerName(kind) }));

      expect(await screen.findByText(`${kind} invocation error`)).toBeTruthy();
    });
  },
);

it('says a pause without a failure was manual', async () => {
  setResult('paused', {
    data: { pausedAt: '2026-11-25T15:42:16.165Z' },
    error: null,
    isPending: false,
  });
  renderStatus('paused');

  fireEvent.click(screen.getByRole('button', { name: triggerName('paused') }));

  expect(await screen.findByText('Paused manually')).toBeTruthy();
  expect(screen.getByText('No failure led to this pause.')).toBeTruthy();
});

function classes(element: Element | null | undefined) {
  return element?.getAttribute('class')?.split(/\s+/) ?? [];
}

describe('fit density', () => {
  const now = new Date().toISOString();

  it('keeps the status on one 24px line, drops detail words and chevrons as the cell narrows, and wraps "for" away only when it does not fit', () => {
    const { container } = render(
      <Status
        density="fit"
        invocation={
          {
            id: 'inv-suspended',
            status: 'suspended',
            modified_at: now,
            suspended_waiting_future_json: { Single: { CompletionId: 1 } },
          } as Invocation
        }
      />,
    );

    expect(classes(container.firstElementChild)).toContain('@container/status');
    expect(classes(screen.getByText('Suspended').closest('.badge'))).toEqual(
      expect.arrayContaining(['h-6', 'pr-px']),
    );
    const awaiting = screen.getByRole('button', { name: 'Awaiting 1 entry' });
    expect(classes(awaiting)).toEqual(
      expect.arrayContaining(['h-5', 'border', 'py-0']),
    );
    expect(classes(awaiting)).not.toContain('border-transparent');
    expect(
      classes(awaiting.querySelector('.lucide-chevrons-up-down')),
    ).toContain('@max-[12rem]/status:hidden');
    const count = awaiting.querySelector('[class*="@max-[10rem]"]');
    expect(count?.textContent).toBe('1 entry');
    expect(classes(count?.querySelector('span'))).toContain(
      '@max-[15rem]/status:hidden',
    );
    const prefix = screen.getByText('for');
    expect(classes(prefix)).toContain('whitespace-pre');
    expect(prefix.nextElementSibling?.textContent).toMatch(/\d/);
    expect(classes(prefix.parentElement)).toEqual(
      expect.arrayContaining(['flex-wrap-reverse', 'content-end', 'h-lh']),
    );
    expect(classes(prefix.parentElement)).not.toContain('truncate');
    expect(prefix.parentElement?.className).not.toContain('mask-image');
    const anchor = prefix.parentElement?.lastElementChild;
    expect(anchor?.getAttribute('aria-hidden')).toBe('true');
    expect(classes(anchor)).toEqual(expect.arrayContaining(['h-lh', 'w-0']));
  });

  it('keeps the "in" of a scheduled time, names the error chip, and shows the error code down to 8rem', () => {
    const { container } = render(
      <>
        <Status
          density="fit"
          invocation={
            {
              id: 'inv-scheduled',
              status: 'scheduled',
              scheduled_start_at: new Date(
                Date.now() + 3_600_000,
              ).toISOString(),
            } as Invocation
          }
        />
        <Status
          density="fit"
          invocation={
            {
              id: 'inv-failed',
              status: 'failed',
              completed_at: now,
              completion_failure: '[500] boom',
            } as Invocation
          }
        />
      </>,
    );

    expect(container.querySelector('.whitespace-pre')).toBeNull();
    expect(container.textContent).toContain('in ');
    expect(classes(screen.getByText('500'))).toContain(
      '@max-[8rem]/status:hidden',
    );
    expect(
      screen.getByRole('button', { name: 'Completion failure 500' }),
    ).toBeTruthy();
    const relative = container.querySelector('[class*="min-w-[6.5ch]"]');
    expect(relative?.textContent).toMatch(/ ago$/);
    expect(container.querySelectorAll('[class*="min-w-[6.5ch]"]')).toHaveLength(
      1,
    );
  });

  it('uses the short attempt prefix in any table look', () => {
    render(
      <Status
        density="fit"
        invocation={
          {
            id: 'inv-running',
            status: 'running',
            isRetrying: true,
            retry_count: 2,
            last_start_at: now,
            running_at: now,
          } as Invocation
        }
      />,
    );

    expect(screen.getByText('attempt for')).toBeTruthy();
    expect(screen.queryByText(/Current attempt/)).toBeNull();
  });

  it('keeps the running time for an invocation that resumed without failing', () => {
    render(
      <Status
        density="fit"
        invocation={
          {
            id: 'inv-resumed',
            status: 'running',
            isRetrying: false,
            retry_count: 4,
            last_start_at: now,
            running_at: now,
          } as Invocation
        }
      />,
    );

    expect(screen.queryByText('attempt for')).toBeNull();
  });

  it('names the retrying error chip by its attempt', () => {
    render(<Status density="fit" invocation={invocation('transient')} />);

    expect(
      screen.getByRole('button', { name: 'Last failure, 3rd attempt' }),
    ).toBeTruthy();
  });

  it('leaves the default status untouched', () => {
    render(
      <Status
        invocation={
          {
            id: 'inv-suspended',
            status: 'suspended',
            suspended_waiting_future_json: { Single: { CompletionId: 1 } },
          } as Invocation
        }
        timeline={false}
      />,
    );

    expect(
      classes(screen.getByText('Suspended').closest('.badge')),
    ).not.toContain('h-5');
    expect(
      classes(screen.getByRole('button', { name: /awaiting 1 entry/ })),
    ).not.toContain('py-0');
  });
});

describe('time next to the status', () => {
  const HOUR = 60 * 60 * 1000;
  const DAY = 24 * HOUR;
  const at = (offset: number) => new Date(Date.now() + offset).toISOString();
  const timeText = (container: Element) =>
    container.querySelector('[class*="tabular-nums"][class*="min-w-["]')
      ?.textContent;

  function backingOff(nextRetryAt: string) {
    return {
      id: 'inv-backing-off',
      status: 'backing-off',
      isRetrying: true,
      retry_count: 7,
      next_retry_at: nextRetryAt,
      vqueue: { transitioned_at: at(-35 * 60 * 1000) },
    } as unknown as Invocation;
  }

  it('shows how long it has been backing off', () => {
    const { container } = render(
      <Status density="fit" invocation={backingOff(at(7 * HOUR))} />,
    );

    expect(screen.getByText('for')).toBeTruthy();
    expect(timeText(container)).toMatch(/^3[45]m/);
  });

  it('shows the next retry when the server has no status change time', () => {
    const { container } = render(
      <Status
        density="fit"
        invocation={
          {
            id: 'inv-legacy',
            status: 'backing-off',
            isRetrying: true,
            retry_count: 2,
            next_retry_at: at(7 * HOUR),
          } as Invocation
        }
      />,
    );

    expect(timeText(container)).toMatch(/^in \d+h/);
  });

  it('says how late an overdue scheduled start is', () => {
    const { container } = render(
      <Status
        density="fit"
        invocation={
          {
            id: 'inv-scheduled',
            status: 'scheduled',
            scheduled_start_at: at(-5 * 60 * 1000),
          } as Invocation
        }
      />,
    );

    expect(timeText(container)).toMatch(/^\d+m.* late$/);
  });

  it('hides the attempt word and chevron next to the time in fit cells', () => {
    render(<Status density="fit" invocation={backingOff(at(7 * HOUR))} />);

    const chip = screen.getByRole('button', {
      name: 'Last failure, 7th attempt',
    });
    expect(classes(chip.querySelector('.lucide-chevrons-up-down'))).toContain(
      'hidden',
    );
    expect(classes(screen.getByText('attempt'))).toContain('hidden');
  });

  it('keeps the attempt word and chevron without a time', () => {
    render(
      <Status
        density="fit"
        invocation={backingOff(at(7 * HOUR))}
        timeline={false}
      />,
    );

    const chip = screen.getByRole('button', {
      name: 'Last failure, 7th attempt',
    });
    expect(
      classes(chip.querySelector('.lucide-chevrons-up-down')),
    ).not.toContain('hidden');
    expect(classes(screen.getByText('attempt'))).not.toContain('hidden');
  });

  it.each([
    [7 * HOUR, /^Next retry in 7h$/],
    [-3 * DAY, /^Retry was due 3d ago, still waiting to run$/],
  ])('titles the last failure with the next retry', async (offset, title) => {
    render(<Status density="fit" invocation={backingOff(at(offset))} />);

    fireEvent.click(
      screen.getByRole('button', { name: 'Last failure, 7th attempt' }),
    );

    expect(await screen.findByText(title)).toBeTruthy();
  });

  it('shows the status details on hover in fit cells', async () => {
    const user = userEvent.setup();
    render(<Status density="fit" invocation={backingOff(at(-3 * DAY))} />);

    await user.hover(screen.getByText('Backing off'));

    expect(
      await screen.findByText('Waits to retry after a failed attempt'),
    ).toBeTruthy();
    expect(screen.getByText('Failed attempts')).toBeTruthy();
    expect(screen.getByText('was due 3d ago, waiting to run')).toBeTruthy();
  });

  it.each([
    ['a later attempt is running', -2 * 1000, true],
    ['the first attempt is running', -3 * HOUR, false],
  ])(
    'shows First attempt only when %s',
    async (_, lastStartOffset, showsFirstAttempt) => {
      const user = userEvent.setup();
      render(
        <Status
          density="fit"
          invocation={
            {
              id: 'inv-running',
              status: 'running',
              retry_count: 1,
              running_at: at(-3 * HOUR),
              last_start_at: at(lastStartOffset),
            } as unknown as Invocation
          }
        />,
      );

      await user.hover(screen.getByText('Running'));

      expect(await screen.findByText('Attempt started')).toBeTruthy();
      expect(!!screen.queryByText('First attempt')).toBe(showsFirstAttempt);
    },
  );

  it('keeps the label plain outside fit cells', async () => {
    const user = userEvent.setup();
    render(<Status invocation={backingOff(at(7 * HOUR))} />);

    await user.hover(screen.getByText('Backing off'));
    await new Promise((resolve) => setTimeout(resolve, 400));

    expect(
      screen.queryByText('Waits to retry after a failed attempt'),
    ).toBeNull();
  });

  it.each(['ready', 'yielded'] as const)(
    'shows how long a %s invocation has waited',
    (status) => {
      const { container } = render(
        <Status
          density="fit"
          invocation={
            {
              id: `inv-${status}`,
              status,
              vqueue: { transitioned_at: at(-2 * HOUR) },
            } as unknown as Invocation
          }
        />,
      );

      expect(screen.getByText('for')).toBeTruthy();
      expect(timeText(container)).toMatch(/^\dh/);
    },
  );
});

describe('attempts left', () => {
  function backingOffCharge(retryAttempts: number) {
    return {
      id: 'inv-charge',
      status: 'backing-off',
      isRetrying: true,
      retry_count: retryAttempts,
      target_service_name: 'Payments',
      target_handler_name: 'charge',
      vqueue: { retry_attempts: retryAttempts },
    } as unknown as Invocation;
  }

  it('says how many attempts of the limit failed and that it pauses after', () => {
    services = payments(DEFAULT_POLICY);
    render(<Status invocation={backingOffCharge(10)} timeline={false} />);

    expect(screen.getByText(/^10 of 70 attempts failed/)).toBeTruthy();
    expect(screen.getByText('· then pauses')).toBeTruthy();
    expect(screen.queryByText(/2nd/)).toBeNull();
  });

  it('takes the policy from the pinned deployment, not the latest one', () => {
    services = payments(DEFAULT_POLICY);
    deploymentResult = {
      data: {
        services: [
          ...payments(DEFAULT_POLICY, {
            max_attempts: 6,
            on_max_attempts: 'Kill',
          }).values(),
        ],
      },
      isPending: false,
      isError: false,
    };
    render(
      <Status
        invocation={{
          ...backingOffCharge(4),
          pinned_deployment_id: 'dp_old',
        }}
        timeline={false}
      />,
    );

    expect(apiHooks.useDeploymentDetails).toHaveBeenCalledWith(
      'dp_old',
      expect.objectContaining({ enabled: true }),
    );
    expect(screen.getByText(/^4 of 6 attempts failed/)).toBeTruthy();
    expect(screen.getByText('· then gets killed')).toBeTruthy();
  });

  it('waits for the pinned deployment before naming the limit', () => {
    services = payments(DEFAULT_POLICY);
    deploymentResult = { data: undefined, isPending: true, isError: false };
    render(
      <Status
        invocation={{
          ...backingOffCharge(4),
          pinned_deployment_id: 'dp_old',
        }}
        timeline={false}
      />,
    );

    expect(screen.queryByText(/of 70/)).toBeNull();
    expect(screen.getByText('4th')).toBeTruthy();
  });

  it('keeps the ordinal when the pinned deployment cannot be read', () => {
    services = payments(DEFAULT_POLICY);
    deploymentResult = { data: undefined, isPending: false, isError: true };
    render(
      <Status
        invocation={{
          ...backingOffCharge(4),
          pinned_deployment_id: 'dp_old',
        }}
        timeline={false}
      />,
    );

    expect(screen.queryByText(/of 70/)).toBeNull();
    expect(screen.getByText('4th')).toBeTruthy();
  });

  it('follows a handler override that kills', () => {
    services = payments(DEFAULT_POLICY, {
      max_attempts: 6,
      on_max_attempts: 'Kill',
    });
    render(<Status invocation={backingOffCharge(4)} timeline={false} />);

    expect(screen.getByText(/^4 of 6 attempts failed/)).toBeTruthy();
    expect(screen.getByText('· then gets killed')).toBeTruthy();
  });

  it('says there is no limit when the policy has none', () => {
    services = payments({ ...DEFAULT_POLICY, max_attempts: null });
    render(<Status invocation={backingOffCharge(12)} timeline={false} />);

    expect(screen.getByText(/^12 attempts failed/)).toBeTruthy();
    expect(screen.getByText('· no limit')).toBeTruthy();
  });

  it('keeps the ordinal when the service policy is unknown', () => {
    render(<Status invocation={backingOffCharge(10)} timeline={false} />);

    expect(screen.getByText('10th')).toBeTruthy();
    expect(screen.queryByText(/of 70/)).toBeNull();
  });

  it('keeps the short ordinal in fit cells', () => {
    services = payments(DEFAULT_POLICY);
    render(
      <Status
        density="fit"
        invocation={backingOffCharge(10)}
        timeline={false}
      />,
    );

    expect(
      screen.getByRole('button', { name: 'Last failure, 10th attempt' }),
    ).toBeTruthy();
    expect(screen.queryByText(/of 70/)).toBeNull();
  });

  it('puts the line in the hover note instead of the failed attempts', async () => {
    const user = userEvent.setup();
    services = payments(DEFAULT_POLICY);
    render(<Status density="fit" invocation={backingOffCharge(10)} />);

    await user.hover(screen.getByText('Backing off'));

    expect(
      await screen.findByText(
        '10 of 70 attempts failed · 60 attempts left · then pauses',
      ),
    ).toBeTruthy();
    expect(screen.queryByText('Failed attempts')).toBeNull();
  });
});

describe('kind of the last error', () => {
  function heldUp(
    status: 'backing-off' | 'paused',
    errorCode: string,
    relatedCommandType?: string,
  ) {
    return {
      id: `inv-${status}`,
      status,
      isRetrying: status === 'backing-off',
      retry_count: 3,
      last_failure_error_code: errorCode,
      last_failure_related_command_type: relatedCommandType,
    } as Invocation;
  }

  it('names a handler error in the retrying error chip', () => {
    render(
      <Status invocation={heldUp('backing-off', 'RT0007')} timeline={false} />,
    );

    expect(screen.getByRole('button', { name: 'Handler error' })).toBeTruthy();
    expect(screen.queryByText(/3rd/)).toBeNull();
  });

  it('keeps the retry outcome alongside a confirmed mismatch and links to the command', async () => {
    services = payments(DEFAULT_POLICY);
    render(
      <Status
        density="fit"
        invocation={{
          ...heldUp('backing-off', 'RT0016'),
          target_service_name: 'Payments',
          target_handler_name: 'charge',
          last_failure: 'Journal mismatch during replay',
          last_failure_related_command_index: 3,
        }}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Journal mismatch' }));
    expect(await screen.findByText(/Needs a code fix/)).toBeTruthy();
    expect(
      screen.getByText(
        '3 of 70 attempts failed · 67 attempts left · then pauses',
      ),
    ).toBeTruthy();
    expect(
      screen
        .getByRole('link', { name: 'Go to command #3' })
        .getAttribute('href'),
    ).toBe('/invocations/inv-backing-off#command-3');
  });

  it('opens the invocation when only the entry index is known', async () => {
    render(
      <Status
        invocation={{
          ...heldUp('backing-off', 'RT0007'),
          last_failure: 'Connection closed',
          last_failure_related_entry_index: 5,
        }}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /3rd attempt/ }));
    expect(
      (
        await screen.findByRole('link', { name: 'Open invocation' })
      ).getAttribute('href'),
    ).toBe('/invocations/inv-backing-off');
    expect(screen.queryByText(/code fix/)).toBeNull();
  });

  it('names a journal mismatch in the paused error chip', () => {
    render(
      <Status
        invocation={heldUp('paused', 'RT0016', 'Run')}
        timeline={false}
      />,
    );

    expect(
      screen.getByRole('button', { name: 'Journal mismatch' }),
    ).toBeTruthy();
    expect(screen.getByText('Mismatch')).toBeTruthy();
    expect(screen.queryByText('after…')).toBeNull();
  });

  it('keeps the attempt for an error in a run block', () => {
    render(
      <Status
        invocation={heldUp('backing-off', 'RT0007', 'Run')}
        timeline={false}
      />,
    );

    expect(screen.getByRole('button', { name: /3rd attempt/ })).toBeTruthy();
    expect(screen.queryByText('Handler error')).toBeNull();
  });

  it('names the error the popover loaded when the row is older', async () => {
    transientResult = {
      data: {
        message: 'Deployment is unreachable',
        relatedRestateErrorCode: 'RT0007',
        relatedCommandIndex: 1,
        relatedCommandType: 'Run',
      },
      error: null,
      isPending: false,
    };
    render(
      <Status
        invocation={heldUp('backing-off', 'RT0016', 'Run')}
        timeline={false}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Journal mismatch' }));

    expect(await screen.findByText('Deployment is unreachable')).toBeTruthy();
    expect(screen.getByText('Last failure')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Go to command #1' })).toBeTruthy();
    expect(screen.queryByText(/code fix/)).toBeNull();
    expect(screen.queryByText(/Journal mismatch/)).toBeNull();
    expect(screen.getByText('Mismatch')).toBeTruthy();
  });

  it('keeps the kind of the row on the chip when an error is cached', () => {
    transientResult = {
      data: {
        message: 'Journal mismatch at command 2',
        relatedRestateErrorCode: 'RT0016',
        relatedCommandIndex: 2,
        relatedCommandType: 'Run',
      },
      error: null,
      isPending: false,
    };
    apiHooks.useGetTransientError.mockImplementation(() => transientResult);
    render(
      <Status invocation={heldUp('backing-off', 'RT0007')} timeline={false} />,
    );

    expect(screen.getByRole('button', { name: 'Handler error' })).toBeTruthy();
    expect(screen.queryByText('Mismatch')).toBeNull();
  });

  it('names the loaded error when the row had no kind yet', async () => {
    pausedResult = {
      data: {
        message: 'Journal mismatch at command 2',
        relatedRestateErrorCode: 'RT0016',
        relatedCommandIndex: 2,
        relatedCommandType: 'Run',
      },
      error: null,
      isPending: false,
    };
    render(
      <Status
        invocation={heldUp('paused', 'RT0007', 'Run')}
        timeline={false}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /after…/ }));

    expect(
      await screen.findByText('Journal mismatch · Paused after'),
    ).toBeTruthy();
  });

  it('drops the kind of the row when the pause was manual', async () => {
    pausedResult = {
      data: { pausedAt: '2026-11-25T15:42:16.165Z' },
      error: null,
      isPending: false,
    };
    render(
      <Status
        invocation={heldUp('paused', 'RT0016', 'Run')}
        timeline={false}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Journal mismatch' }));

    expect(await screen.findByText('Paused manually')).toBeTruthy();
    expect(screen.queryByText(/Journal mismatch/)).toBeNull();
  });
});

describe('awaiting chip', () => {
  function suspended(future: Invocation['suspended_waiting_future_json']) {
    return {
      id: 'inv-suspended',
      status: 'suspended',
      suspended_waiting_future_json: future,
    } as Invocation;
  }

  it('tightens the right padding only when the chip shows', () => {
    const { unmount } = render(
      <Status
        invocation={suspended({ Single: { CompletionId: 1 } })}
        timeline={false}
      />,
    );
    expect(classes(screen.getByText('Suspended').closest('.badge'))).toContain(
      'pr-0.5',
    );
    unmount();

    render(<Status invocation={suspended({ Unknown: [] })} timeline={false} />);
    expect(screen.queryByRole('button', { name: /awaiting/ })).toBeNull();
    expect(
      classes(screen.getByText('Suspended').closest('.badge')),
    ).not.toContain('pr-0.5');
  });
});
