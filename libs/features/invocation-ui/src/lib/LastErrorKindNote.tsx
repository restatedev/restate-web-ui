import { Fragment } from 'react';
import type { LastErrorKind } from '@restate/data-access-admin-api-spec';
import { Callout } from '@restate/ui-callout';
import { Link } from '@restate/ui-link';
import { LAST_ERROR_KIND_COPY } from './lastErrorKind';

export function LastErrorKindNote({
  kind,
  className,
}: {
  kind: LastErrorKind;
  className?: string;
}) {
  const copy = LAST_ERROR_KIND_COPY[kind];
  return (
    <Callout intent="danger" title={copy.label} className={className}>
      {copy.summary}
      {copy.links.map((link, index) => (
        <Fragment key={link.href}>
          {index === 0 ? ' ' : ' · '}
          <Link
            href={link.href}
            target="_blank"
            rel="noopener noreferrer"
            intent="danger"
          >
            {link.label}
          </Link>
        </Fragment>
      ))}
    </Callout>
  );
}
