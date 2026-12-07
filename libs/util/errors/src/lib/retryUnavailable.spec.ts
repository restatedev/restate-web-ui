import { describe, expect, it } from 'vitest';
import { RestateError } from './RestateError.js';
import { UnauthorizedError } from './UnauthorizedError.js';
import { retryUnavailable } from './retryUnavailable.js';

function errorWithStatus(status: number) {
  return new RestateError('error', undefined, undefined, undefined, status);
}

describe('retryUnavailable', () => {
  it('retries a 503 twice, then gives up', () => {
    const unavailable = errorWithStatus(503);
    expect(retryUnavailable(0, unavailable)).toBe(true);
    expect(retryUnavailable(1, unavailable)).toBe(true);
    expect(retryUnavailable(2, unavailable)).toBe(false);
  });

  it('does not retry other errors', () => {
    expect(retryUnavailable(0, errorWithStatus(500))).toBe(false);
    expect(retryUnavailable(0, errorWithStatus(404))).toBe(false);
    expect(retryUnavailable(0, new UnauthorizedError())).toBe(false);
    expect(retryUnavailable(0, new Error('network'))).toBe(false);
  });
});
