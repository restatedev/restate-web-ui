import { isScopeName } from '@restate/util-scope';

const { compare } = new Intl.Collator('en', { numeric: true });

export function sortScopeNames(scopes: { scope: string }[]) {
  return scopes.map(({ scope }) => scope).sort(compare);
}

export function getScopeOptions(
  names: string[],
  query: string,
  isComplete: boolean,
) {
  const text = query.trim();
  const search = text.toLowerCase();
  const matches = names.filter((name) => name.toLowerCase().includes(search));
  const exact =
    matches.find((name) => name === text) ??
    matches.find((name) => name.toLowerCase() === search);
  return {
    options: exact
      ? [exact, ...matches.filter((name) => name !== exact)]
      : matches,
    typedScope:
      !isComplete && isScopeName(text) && exact !== text ? text : undefined,
  };
}
