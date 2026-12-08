import {
  getLastErrorKind,
  isCodeLastErrorKind,
  type LastErrorKind,
} from '@restate/data-access-admin-api-spec';

export const LAST_ERROR_KIND_COPY: Record<
  LastErrorKind,
  { label: string; summary: string; link: { href: string; label: string } }
> = {
  'journal-mismatch': {
    label: 'Journal mismatch',
    summary:
      "retrying won't help, the code doesn't match the recorded journal.",
    link: {
      href: 'https://docs.restate.dev/services/versioning',
      label: 'Versioning',
    },
  },
  handler: {
    label: 'Handler error',
    summary:
      'the handler fails outside any run block, so each retry hits the same error.',
    link: {
      href: 'https://docs.restate.dev/guides/error-handling',
      label: 'Error handling',
    },
  },
  run: {
    label: 'Error in a run',
    summary:
      'a run block fails, often on a call to another system. Retries help once it recovers.',
    link: {
      href: 'https://docs.restate.dev/guides/error-handling',
      label: 'Error handling',
    },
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
