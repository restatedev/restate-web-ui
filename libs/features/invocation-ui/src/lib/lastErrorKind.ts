export type LastErrorKind = 'journal-mismatch' | 'handler';

export function getJournalErrorKind(
  error: {
    relatedRestateErrorCode?: string | null;
    relatedCommandIndex?: number | null;
    relatedCommandType?: string | null;
    error?: { restateCode?: string | null } | null;
  },
  parentIndex?: number,
) {
  return getLastErrorKind({
    errorCode: error.relatedRestateErrorCode ?? error.error?.restateCode,
    relatedCommandIndex: error.relatedCommandIndex ?? parentIndex,
    relatedCommandType: error.relatedCommandType,
  });
}

export function getLastErrorKind({
  errorCode,
  relatedCommandIndex,
  relatedCommandType,
}: {
  errorCode?: string | null;
  relatedCommandIndex?: number | null;
  relatedCommandType?: string | null;
}): LastErrorKind | undefined {
  if (errorCode === 'RT0016') return 'journal-mismatch';
  const hasRelatedCommand =
    (relatedCommandIndex !== undefined && relatedCommandIndex !== null) ||
    Boolean(relatedCommandType);
  if (errorCode === 'RT0007' && !hasRelatedCommand) return 'handler';
  return undefined;
}

export const LAST_ERROR_KIND_COPY: Record<
  LastErrorKind,
  {
    label: string;
    shortLabel: string;
    lead: string;
    fix: string;
    links: { href: string; label: string }[];
  }
> = {
  'journal-mismatch': {
    label: 'Journal mismatch',
    shortLabel: 'Mismatch',
    lead: 'Needs a code fix',
    fix: 'retries replay the same code, so they keep failing until the deployed code matches the steps recorded in the journal.',
    links: [
      {
        href: 'https://docs.restate.dev/services/versioning#journal-mismatch-errors',
        label: 'How to fix it',
      },
    ],
  },
  handler: {
    label: 'Handler error',
    shortLabel: 'Handler error',
    lead: 'Likely needs a code fix',
    fix: "retries run the same code, so a bug keeps failing until you deploy a fix and resume the invocation on it. Throw a terminal error for failures that shouldn't be retried.",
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
};

interface RetryState {
  status?: string;
  isRetrying?: boolean;
}

export function isInvocationHeldUp(invocation?: RetryState) {
  return (
    invocation?.status === 'backing-off' ||
    invocation?.status === 'paused' ||
    Boolean(invocation?.isRetrying)
  );
}

export function getInvocationCodeErrorKind(
  invocation: RetryState & {
    last_failure_error_code?: string | null;
    last_failure_related_command_index?: number | null;
    last_failure_related_entry_index?: number | null;
    last_failure_related_command_type?: string | null;
  },
) {
  if (!isInvocationHeldUp(invocation)) return undefined;
  return getLastErrorKind({
    errorCode: invocation.last_failure_error_code,
    relatedCommandIndex:
      invocation.last_failure_related_command_index ??
      invocation.last_failure_related_entry_index,
    relatedCommandType: invocation.last_failure_related_command_type,
  });
}
