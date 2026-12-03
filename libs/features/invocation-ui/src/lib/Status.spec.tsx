import type { Invocation } from '@restate/data-access-admin-api-spec';
import { fireEvent, render, screen } from '@testing-library/react';
import { Status } from './Status';

const apiHooks = vi.hoisted(() => ({
  useGetPausedError: vi.fn(),
  useGetTransientError: vi.fn(),
}));

vi.mock('@restate/data-access-admin-api-hooks', async (importOriginal) => ({
  ...(await importOriginal<
    typeof import('@restate/data-access-admin-api-hooks')
  >()),
  useGetPausedError: apiHooks.useGetPausedError,
  useGetTransientError: apiHooks.useGetTransientError,
}));

interface ErrorQueryResult {
  data?: {
    message?: string;
    relatedRestateErrorCode?: string;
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

beforeEach(() => {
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

it('keeps paused and transient error queries disabled until their popovers open', () => {
  render(
    <>
      <Status invocation={invocation('paused')} timeline={false} />
      <Status invocation={invocation('transient')} timeline={false} />
    </>,
  );

  expect(apiHooks.useGetPausedError).toHaveBeenLastCalledWith(
    'inv-paused',
    expect.objectContaining({ enabled: false }),
  );
  expect(apiHooks.useGetTransientError).toHaveBeenLastCalledWith(
    'inv-transient',
    expect.objectContaining({ enabled: false }),
  );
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
