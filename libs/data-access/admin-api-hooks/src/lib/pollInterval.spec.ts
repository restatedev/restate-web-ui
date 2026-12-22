import { RestateError, UnauthorizedError } from '@restate/util-errors';
import { getPollInterval } from './pollInterval';

function errorWithStatus(status: number) {
  return new RestateError('error', undefined, undefined, undefined, status);
}

describe('getPollInterval', () => {
  it('uses the given interval after a success', () => {
    expect(getPollInterval({ status: 'success', error: null }, 1000)).toBe(
      1000,
    );
  });

  it.each([
    errorWithStatus(500),
    errorWithStatus(503),
    new UnauthorizedError(),
    new TypeError('Failed to fetch'),
  ])('keeps polling slowly after %s', (error) => {
    expect(getPollInterval({ status: 'error', error }, 1000)).toBe(10_000);
  });

  it('stops after a 404', () => {
    expect(
      getPollInterval({ status: 'error', error: errorWithStatus(404) }, 1000),
    ).toBe(false);
  });

  it('waits for the first answer', () => {
    expect(getPollInterval({ status: 'pending', error: null }, 1000)).toBe(
      false,
    );
  });
});
