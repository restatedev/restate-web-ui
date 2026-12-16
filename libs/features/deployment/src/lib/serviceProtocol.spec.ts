import { describe, expect, it } from 'vitest';
import {
  formatServiceProtocol,
  isDeprecatedDeployment,
} from './serviceProtocol';

const range = (min: number, max: number) => ({
  min_protocol_version: min,
  max_protocol_version: max,
});

describe('isDeprecatedDeployment', () => {
  it('flags a deployment whose newest service protocol is too old', () => {
    expect(isDeprecatedDeployment(range(1, 4))).toBe(true);
    expect(isDeprecatedDeployment(range(1, 5))).toBe(false);
    expect(isDeprecatedDeployment(range(5, 8))).toBe(false);
  });

  it('does not flag a deployment that only serves Actors', () => {
    expect(isDeprecatedDeployment(range(0, 0))).toBe(false);
  });

  it('does not flag a deployment that has not loaded', () => {
    expect(isDeprecatedDeployment(undefined)).toBe(false);
    expect(isDeprecatedDeployment({})).toBe(false);
  });
});

describe('formatServiceProtocol', () => {
  it('names the versions, or explicit recovery when there are none', () => {
    expect(formatServiceProtocol(range(5, 8))).toBe('v5 – v8');
    expect(formatServiceProtocol(range(5, 5))).toBe('v5');
    expect(formatServiceProtocol(range(0, 0))).toBe('explicit recovery');
  });
});
