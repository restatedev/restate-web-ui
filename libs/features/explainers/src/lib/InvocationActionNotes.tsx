import { Link } from '@restate/ui-link';
import type { ComponentProps, PropsWithChildren } from 'react';

const DOCS =
  'https://docs.restate.dev/services/invocation/managing-invocations';

function LearnMore(
  props: Pick<ComponentProps<typeof Link>, 'href' | 'intent'>,
) {
  return (
    <p>
      <Link {...props} target="_blank" rel="noopener noreferrer">
        Learn more…
      </Link>
    </p>
  );
}

export function CancelNotes() {
  return (
    <>
      <ul>
        <li>Frees resources and lets your handler roll back its changes.</li>
        <li>Doesn’t wait for the cleanup, which can finish later.</li>
        <li>In rare cases it has no effect. Cancel again if needed.</li>
      </ul>
      <LearnMore href={`${DOCS}#cancel`} intent="info" />
    </>
  );
}

export function KillNotes() {
  return (
    <>
      <ul>
        <li>Immediately stops all calls in the invocation tree.</li>
        <li>
          <strong>Doesn’t run compensation logic</strong>, so your service may
          be left in an inconsistent state.
        </li>
      </ul>
      <p>Use it only as a last resort, after trying other fixes.</p>
      <LearnMore href={`${DOCS}#kill`} intent="warning" />
    </>
  );
}

export function PurgeNotes() {
  return (
    <>
      <ul>
        <li>Deletes the result and the journal before retention ends.</li>
        <li>For a workflow run, also deletes its state.</li>
        <li>A request with the same idempotency key will run again.</li>
      </ul>
      <LearnMore href={`${DOCS}#purge`} intent="info" />
    </>
  );
}

export function RestartNotes({
  children,
  section = 'restart-as-new',
}: PropsWithChildren<{ section?: 'restart-as-new' | 'restart-from-prefix' }>) {
  return (
    <>
      <ul>
        {children}
        <li>Leaves the original unchanged.</li>
      </ul>
      <LearnMore href={`${DOCS}#${section}`} intent="info" />
    </>
  );
}
