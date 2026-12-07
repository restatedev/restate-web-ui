import { RestateError } from './RestateError.js';

const MAX_UNAVAILABLE_RETRIES = 2;

/**
 * React Query `retry` policy that retries only `503 Service Unavailable`.
 * The admin API answers 503 for a moment while a restarting node loads its
 * schema, so a short retry hides a rolling restart. Other errors fail at once.
 */
export function retryUnavailable(failureCount: number, error: unknown) {
  return (
    error instanceof RestateError &&
    error.status === 503 &&
    failureCount < MAX_UNAVAILABLE_RETRIES
  );
}
