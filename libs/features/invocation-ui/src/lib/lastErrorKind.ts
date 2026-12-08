import {
  getLastErrorKind,
  isCodeLastErrorKind,
  type LastErrorKind,
} from '@restate/data-access-admin-api-spec';

export const LAST_ERROR_KIND_COPY: Record<
  LastErrorKind,
  {
    label: string;
    summary: string;
    links: { href: string; label: string }[];
  }
> = {
  'journal-mismatch': {
    label: 'Journal mismatch',
    summary:
      "the code took different steps than the ones recorded in this invocation's journal, so every retry fails the same way. This happens when a deployment's code changes in place, or when the handler isn't deterministic.",
    links: [
      {
        href: 'https://docs.restate.dev/services/versioning#journal-mismatch-errors',
        label: 'How to fix it',
      },
    ],
  },
  handler: {
    label: 'Handler error',
    summary:
      'the handler threw an error outside any run block. If it is a bug, retries fail the same way until you deploy a fix and resume the invocation on it. Throw a terminal error for failures that should not be retried.',
    links: [
      {
        href: 'https://docs.restate.dev/services/versioning#pause-invocations-and-resume-on-a-new-deployment',
        label: 'Resume on a fix',
      },
      {
        href: 'https://docs.restate.dev/guides/error-handling#application-errors-terminal',
        label: 'Terminal errors',
      },
    ],
  },
  run: {
    label: 'Error in a run',
    summary:
      'a run block failed, often on a call to another system. Retries go on until it recovers or the retry policy runs out.',
    links: [
      {
        href: 'https://docs.restate.dev/guides/error-handling#at-the-run-block-level',
        label: 'Run retries',
      },
    ],
  },
};

export function getInvocationCodeErrorKind(invocation: {
  status?: string;
  isRetrying?: boolean;
  last_failure_error_code?: string | null;
  last_failure_related_command_type?: string | null;
}) {
  const isHeldUp =
    invocation.status === 'backing-off' ||
    invocation.status === 'paused' ||
    Boolean(invocation.isRetrying);
  if (!isHeldUp) return undefined;
  const kind = getLastErrorKind({
    errorCode: invocation.last_failure_error_code,
    relatedCommandType: invocation.last_failure_related_command_type,
  });
  return isCodeLastErrorKind(kind) ? kind : undefined;
}
