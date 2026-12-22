import { Callout } from '@restate/ui-callout';
import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';

const MOVED_FROM_STATE = 'movedFromState';

export const movedFromStateNavigation = { [MOVED_FROM_STATE]: true };

function isMovedFromState(state: unknown) {
  return (
    typeof state === 'object' &&
    state !== null &&
    MOVED_FROM_STATE in state &&
    state[MOVED_FROM_STATE] === true
  );
}

export function StateMovedNotice({ className }: { className?: string }) {
  const location = useLocation();
  const navigate = useNavigate();
  const [isShown] = useState(() => isMovedFromState(location.state));

  useEffect(() => {
    if (!isMovedFromState(location.state)) return;
    void navigate(location, { replace: true, state: null });
  }, [location, navigate]);

  if (!isShown) return null;
  return (
    <Callout className={className}>
      The State page is now part of Virtual Objects and Workflows. Open a row to
      see and edit its state.
    </Callout>
  );
}
