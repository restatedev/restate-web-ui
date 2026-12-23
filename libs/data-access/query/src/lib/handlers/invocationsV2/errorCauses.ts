import type { components } from '@restate/data-access-admin-api-spec';

export type ErrorCause = components['schemas']['AttentionInvocationsCauseV2'];
export type SampledError = Omit<ErrorCause, 'key' | 'count'>;

const MAX_MESSAGE_LENGTH = 300;
const HTML = /<(?:!doctype html|html)[\s>]/i;
const HTML_TITLE = /<title[^>]*>([^<]+)<\/title>/i;
const UUID = /\b[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\b/g;
const WORD_WITH_DIGIT =
  /(\b(?:http(?:\/\d(?:\.\d)?)?|status(?:[ _]?code)?|code|errno|error|returned|response|got)\W{1,4})?\b\w*\d\w*\b/g;
const ERROR_NUMBER = /^(?:code|errno|error[ #]+$)/;
const CALLED_URL = /'(https?:\/\/[^']+)'/;
const HTTP_STATUS = /^[345]\d\d$/;
const CODES_WITH_ONE_CAUSE = new Set(['RT0001', 'RT0016']);

export function summarizeErrorMessage(message: string) {
  const title = HTML.test(message) ? message.match(HTML_TITLE)?.[1] : undefined;
  const line =
    (title ?? message)
      .split('\n')
      .map((part) => part.replace(/\s+/g, ' ').trim())
      .find(Boolean) ?? '';
  return line.slice(0, MAX_MESSAGE_LENGTH);
}

export function getCauseKey({
  message,
  code,
  restateCode,
}: Pick<SampledError, 'message' | 'code' | 'restateCode'>) {
  if (restateCode && CODES_WITH_ONE_CAUSE.has(restateCode)) return restateCode;
  const url =
    restateCode === 'RT0010' ? message.match(CALLED_URL)?.[1] : undefined;
  if (url) return `RT0010 ${url}`;
  const text = message
    .toLowerCase()
    .replace(UUID, '#')
    .replace(WORD_WITH_DIGIT, (match, prefix: string | undefined) => {
      if (!prefix) return '#';
      const word = match.slice(prefix.length);
      const isCode =
        HTTP_STATUS.test(word) ||
        (ERROR_NUMBER.test(prefix) && /^\d{1,5}$/.test(word));
      return isCode ? match : `${prefix}#`;
    });
  return [restateCode ?? '', code ?? '', text].join(' ').trim();
}

export function groupErrorCauses(errors: SampledError[]): ErrorCause[] {
  const causes = new Map<string, ErrorCause>();
  for (const error of errors) {
    const key = getCauseKey(error);
    const current = causes.get(key);
    if (!current) {
      causes.set(key, { ...error, key, count: 1 });
      continue;
    }
    current.count += 1;
    if (error.firstAt && (!current.firstAt || error.firstAt < current.firstAt))
      current.firstAt = error.firstAt;
  }
  return [...causes.values()].sort(
    (a, b) => b.count - a.count || a.key.localeCompare(b.key),
  );
}
