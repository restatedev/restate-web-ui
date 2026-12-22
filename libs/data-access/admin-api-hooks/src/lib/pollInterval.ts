import { RestateError } from '@restate/util-errors';

const ERROR_POLL_INTERVAL_MS = 10_000;

export function getPollInterval(
  {
    status,
    error,
  }: { status: 'pending' | 'error' | 'success'; error: unknown },
  interval: number,
) {
  if (status === 'error') {
    return error instanceof RestateError && error.status === 404
      ? false
      : ERROR_POLL_INTERVAL_MS;
  }
  return status === 'success' ? interval : false;
}
