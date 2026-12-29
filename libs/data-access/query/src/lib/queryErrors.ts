import { HTTPError, NetworkError, TimeoutError } from 'ky';
import {
  RestateError,
  UI_ERROR_CODES,
  UnauthorizedError,
} from '@restate/util-errors';
import { QUERY_HANDLER_DOWNSTREAM_TIMEOUT_LABEL } from './handlers/shared.js';

function extractErrorPayload(data: unknown): {
  message?: string;
  code?: string;
} {
  if (typeof data === 'string') {
    return { message: data.trim() || undefined };
  }
  if (data && typeof data === 'object') {
    const { message, error, restate_code } = data as {
      message?: unknown;
      error?: unknown;
      restate_code?: unknown;
    };
    const nestedError =
      error && typeof error === 'object'
        ? (error as { message?: unknown }).message
        : error;
    const detail = message ?? nestedError;
    const code =
      typeof restate_code === 'string' && restate_code
        ? restate_code
        : undefined;
    if (typeof detail === 'string' && detail.trim()) {
      return { message: detail.trim(), code };
    }
    // JSON we don't recognize — surface it raw rather than swallow it.
    return { message: JSON.stringify(data), code };
  }
  return {};
}

function queryError(message: string, code: string | undefined, status: number) {
  return new RestateError(message, code, undefined, undefined, status);
}

export function toQueryError(error: unknown) {
  if (
    error instanceof RestateError ||
    error instanceof UnauthorizedError ||
    (error instanceof Error && error.name === 'AbortError')
  ) {
    return error;
  }
  if (error instanceof HTTPError) {
    if (error.response.status === 401) {
      return new UnauthorizedError();
    }
    const { message, code } = extractErrorPayload(error.data);
    const sentNoMessage =
      typeof error.data === 'string' ||
      !error.response.headers.get('content-type')?.includes('json') ||
      error.response.headers.get('content-length') === '0';
    return queryError(
      message ||
        `${sentNoMessage ? 'The server sent no error message' : 'Couldn’t read the error message in the response'}: ${error.request.method} ${error.request.url}`,
      code,
      error.response.status,
    );
  }
  if (error instanceof TimeoutError) {
    // ky's message is "Request timed out: <method> <url>"; add the threshold.
    return queryError(
      `${error.message} (after ${QUERY_HANDLER_DOWNSTREAM_TIMEOUT_LABEL})`,
      UI_ERROR_CODES.queryTimeout,
      504,
    );
  }
  // Network failures are enriched with the real downstream call in the
  // fetchers (see withRequestContext); other errors carry their own message.
  const detail = error instanceof Error ? error.message?.trim() : undefined;
  return queryError(
    detail || 'Something went wrong. Try again.',
    error instanceof NetworkError
      ? UI_ERROR_CODES.queryUnreachable
      : UI_ERROR_CODES.queryFailed,
    500,
  );
}
