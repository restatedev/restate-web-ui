import type { LastErrorKind } from '@restate/data-access-admin-api-spec';
import { Link } from '@restate/ui-link';
import { tv } from '@restate/util-styles';
import { Fragment } from 'react';
import { LAST_ERROR_KIND_COPY } from './lastErrorKind';

const styles = tv({
  base: 'pl-7 text-sm text-danger-strong',
});

export function LastErrorKindNote({
  kind,
  className,
}: {
  kind: LastErrorKind;
  className?: string;
}) {
  const copy = LAST_ERROR_KIND_COPY[kind];
  return (
    <p className={styles({ className })}>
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
