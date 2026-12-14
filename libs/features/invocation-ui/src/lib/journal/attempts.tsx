import type { JournalEntryV2 } from '@restate/data-access-admin-api-spec';
import { createContext, use } from 'react';

export type AttemptEntry = Extract<
  JournalEntryV2,
  { type?: 'Attempt'; category?: 'event' }
>;

export function getAttemptOpenKey(
  invocationId: string | undefined,
  attemptKey: string | undefined,
) {
  return `${invocationId}:${attemptKey}`;
}

export function getOpenAttemptKeys(
  entriesByInvocation: Record<
    string,
    { journal?: { entries?: JournalEntryV2[] } } | undefined
  >,
  toggles: ReadonlyMap<string, boolean>,
) {
  const openKeys = new Set<string>();
  for (const [invocationId, data] of Object.entries(entriesByInvocation)) {
    const entries = data?.journal?.entries;
    if (!entries) {
      continue;
    }
    const attempts = entries.filter(
      (entry): entry is AttemptEntry =>
        entry.type === 'Attempt' && entry.category === 'event',
    );
    const lastKey = attempts.at(-1)?.attemptKey;
    for (const attempt of attempts) {
      const key = getAttemptOpenKey(invocationId, attempt.attemptKey);
      const isOpen = toggles.get(key) ?? attempt.attemptKey === lastKey;
      if (isOpen) {
        openKeys.add(key);
      }
    }
  }
  return openKeys;
}

const JournalAttemptsContext = createContext<{
  openKeys: ReadonlySet<string>;
  toggle?: (key: string, isOpen: boolean) => void;
}>({ openKeys: new Set() });

export const JournalAttemptsProvider = JournalAttemptsContext.Provider;

export function useJournalAttempts() {
  return use(JournalAttemptsContext);
}
