import { Link } from '@restate/ui-link';
import { Fragment } from 'react';
import { LAST_ERROR_KIND_COPY, type LastErrorKind } from './lastErrorKind';

export function LastErrorKindNote({ kind }: { kind: LastErrorKind }) {
  const copy = LAST_ERROR_KIND_COPY[kind];
  return (
    <p className="pl-7 text-sm text-danger-strong">
      <span className="font-semibold">{copy.lead}:</span> {copy.fix}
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
    </p>
  );
}
