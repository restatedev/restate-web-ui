import { Link } from '@restate/ui-link';
import type { ComponentProps, PropsWithChildren } from 'react';

const DOCS =
  'https://docs.restate.dev/services/invocation/managing-invocations';

function LearnMore(
  props: Pick<ComponentProps<typeof Link>, 'href' | 'intent'>,
) {
  return (
    <Link {...props} target="_blank" rel="noopener noreferrer">
      Learn more…
    </Link>
  );
}

export function CancelNotes() {
  return (
    <ul>
      <li>Frees resources and lets your handler roll back its changes.</li>
      <li>Doesn’t wait for the cleanup, which can finish later.</li>
      <li>
        In rare cases it has no effect. Retry if needed.{' '}
        <LearnMore href={`${DOCS}#cancel`} intent="info" />
      </li>
    </ul>
  );
}

export function KillNotes() {
  return (
    <ul>
      <li>Immediately stops all calls in the invocation tree.</li>
      <li>
        <strong>Doesn’t run compensation logic</strong>, so your service may be
        left in an inconsistent state.
      </li>
      <li>
        Use it only as a last resort.{' '}
        <LearnMore href={`${DOCS}#kill`} intent="warning" />
      </li>
    </ul>
  );
}

export function PurgeNotes() {
  return (
    <ul>
      <li>Deletes the retained result, journal and workflow state.</li>
      <li>
        The same idempotency key or workflow ID can run again.{' '}
        <LearnMore href={`${DOCS}#purge`} intent="info" />
      </li>
    </ul>
  );
}

export function RestartNotes({
  children,
  section = 'restart-as-new',
}: PropsWithChildren<{ section?: 'restart-as-new' | 'restart-from-prefix' }>) {
  return (
    <ul>
      {children}
      <li>
        Leaves the original unchanged.{' '}
        <LearnMore href={`${DOCS}#${section}`} intent="info" />
      </li>
    </ul>
  );
}
