export const LAST_ERROR_KINDS = ['journal-mismatch', 'handler', 'run'] as const;
export type LastErrorKind = (typeof LAST_ERROR_KINDS)[number];

export const CODE_LAST_ERROR_KINDS = [
  'journal-mismatch',
  'handler',
] as const satisfies readonly LastErrorKind[];

export function isLastErrorKind(value: unknown): value is LastErrorKind {
  return LAST_ERROR_KINDS.includes(value as LastErrorKind);
}

export function isCodeLastErrorKind(kind?: LastErrorKind) {
  return kind === 'journal-mismatch' || kind === 'handler';
}

export function getLastErrorKind({
  errorCode,
  relatedCommandType,
}: {
  errorCode?: string | null;
  relatedCommandType?: string | null;
}): LastErrorKind | undefined {
  if (errorCode === 'RT0016') return 'journal-mismatch';
  if (errorCode !== 'RT0007') return undefined;
  if (!relatedCommandType) return 'handler';
  return relatedCommandType === 'Run' ? 'run' : undefined;
}
