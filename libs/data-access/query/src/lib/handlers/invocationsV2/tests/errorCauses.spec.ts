import { describe, expect, it } from 'vitest';
import {
  getCauseKey,
  groupErrorCauses,
  summarizeErrorMessage,
} from '../errorCauses.js';

const error = (message: string, invocationId = 'inv_1') => ({
  message,
  invocationId,
});

describe('summarizeErrorMessage', () => {
  it('keeps the first line of a stack trace', () => {
    expect(
      summarizeErrorMessage('\n  Boom:   no locale\n    at send (/app.js:1)'),
    ).toBe('Boom: no locale');
  });

  it('uses the title of an HTML error page', () => {
    expect(
      summarizeErrorMessage(
        '<!DOCTYPE html>\n<html><head><title>502 Bad Gateway</title></head></html>',
      ),
    ).toBe('502 Bad Gateway');
  });

  it('caps long messages', () => {
    expect(summarizeErrorMessage('x'.repeat(5_000))).toHaveLength(300);
  });
});

describe('getCauseKey', () => {
  it.each([
    [
      'Row 91: unexpected ";" in /data/52aba7a5-4e00-4c1b-ab52-34d3420cf5ce/orders-91.csv:637',
      'Row 12: unexpected ";" in /data/7c10e6b2-90f3-4c55-8df8-1f2f0a1cc6b1/orders-12.csv:8',
    ],
    [
      'Rate limit exceeded, retry after 191s (request req_d0c5adb8-9b2)',
      'Rate limit exceeded, retry after 7s (request req_1f486f44-ee8)',
    ],
    ['Error: 17 rows are invalid', 'Error: 18 rows are invalid'],
    ['returned 12 rows', 'returned 120 rows'],
    ['Invalid code 483920', 'Invalid code 483921'],
    ['Timeout calling acme.Billing', 'timeout calling ACME.billing'],
  ])('treats changing IDs, numbers and case as one cause', (a, b) => {
    expect(getCauseKey(error(a))).toBe(getCauseKey(error(b)));
  });

  it.each([
    ['HTTP 500 from api', 'HTTP 503 from api'],
    ['HTTP/1.1 404 for /orders', 'HTTP/1.1 503 for /orders'],
    ['GET /orders returned 404', 'GET /orders returned 500'],
    ['Unexpected response: 401', 'Unexpected response: 503'],
    ['{"statusCode": 404}', '{"statusCode": 503}'],
    ['{"status": "404"}', '{"status": "503"}'],
    ['expected 200, got 404', 'expected 200, got 500'],
    ['Error 1045 (28000): denied', 'Error 1062 (23000): denied'],
    ['errno: -111', 'errno: -104'],
    ['Unknown column orders', 'Unknown column items'],
    ['', 'No error'],
  ])('keeps %j and %j apart', (a, b) => {
    expect(getCauseKey(error(a))).not.toBe(getCauseKey(error(b)));
  });

  it('separates the same message with different codes', () => {
    expect(getCauseKey({ message: 'failed', code: 500 })).not.toBe(
      getCauseKey({ message: 'failed', code: 409 }),
    );
  });

  it('uses only the code for journal mismatches and abort timeouts', () => {
    for (const restateCode of ['RT0001', 'RT0016'])
      expect(getCauseKey({ message: 'any text', restateCode })).toBe(
        restateCode,
      );
  });

  it('groups network errors by the deployment they call', () => {
    const call = (message: string) =>
      getCauseKey({ message, restateCode: 'RT0010' });
    expect(
      call("error when calling 'http://api:9080/': connection refused"),
    ).toBe(call("cannot reach 'http://api:9080/' after 2 s"));
    expect(call("error when calling 'http://api:9080/'")).not.toBe(
      call("error when calling 'http://api:9081/'"),
    );
  });
});

describe('groupErrorCauses', () => {
  it('counts each cause, keeps its first error time and sorts by count', () => {
    expect(
      groupErrorCauses([
        { ...error('bad row 1', 'inv_a'), firstAt: '2026-01-01T00:05:00.000Z' },
        { ...error('timeout', 'inv_b') },
        { ...error('bad row 2', 'inv_c'), firstAt: '2026-01-01T00:01:00.000Z' },
      ]),
    ).toEqual([
      {
        key: 'bad row #',
        message: 'bad row 1',
        invocationId: 'inv_a',
        firstAt: '2026-01-01T00:01:00.000Z',
        count: 2,
      },
      { key: 'timeout', message: 'timeout', invocationId: 'inv_b', count: 1 },
    ]);
  });
});
