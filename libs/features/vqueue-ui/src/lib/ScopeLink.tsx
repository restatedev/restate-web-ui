import type { ReactNode } from 'react';
import {
  type ScopeLinkFrom,
  useCanPickScope,
  useScopeLink,
} from './useScopeLink';

export interface ScopeLinkProps {
  scope?: string;
  from?: ScopeLinkFrom;
  children: (href?: string) => ReactNode;
}

function ScopeHref({
  scope,
  from,
  children,
}: ScopeLinkProps & { scope: string }) {
  return children(useScopeLink(scope, from));
}

export function ScopeLink({ scope, from, children }: ScopeLinkProps) {
  const canPick = useCanPickScope(scope, from);
  return canPick && scope ? (
    <ScopeHref scope={scope} from={from}>
      {children}
    </ScopeHref>
  ) : (
    children()
  );
}
