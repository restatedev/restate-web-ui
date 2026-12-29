const SCOPED_BASE_URL = /^(.*)\/scopes\/([^/]+)$/;
const SCOPE_NAME = /^[A-Za-z0-9_.-]{1,36}$/;
const LISTS_WITH_DETAILS = [
  '/invocations',
  '/virtual-objects',
  '/workflows',
  '/flow-control/vqueues',
];
const PAGES_WITH_ALL_SCOPES = [
  '/features',
  '/flow-control/rules',
  '/introspection',
  '/query-stats',
];

export function isScopeName(value: string) {
  return SCOPE_NAME.test(value);
}

export function scopedBaseUrl(baseUrl: string, scope?: string) {
  return scope ? `${baseUrl}/scopes/${encodeURIComponent(scope)}` : baseUrl;
}

export function splitScopedBaseUrl(baseUrl: string): {
  baseUrl: string;
  scope?: string;
} {
  const match = SCOPED_BASE_URL.exec(baseUrl);
  return match?.[2]
    ? { baseUrl: match[1] ?? '', scope: decodeURIComponent(match[2]) }
    : { baseUrl };
}

export function toScopeFilters(scope?: string) {
  return scope
    ? [
        {
          field: 'scope' as const,
          type: 'STRING' as const,
          operation: 'EQUALS' as const,
          value: scope,
        },
      ]
    : [];
}

export function omitScopeField<Field extends { id: string }>(
  fields: Field[],
  scope?: string,
) {
  return scope ? fields.filter(({ id }) => id !== 'scope') : fields;
}

export function leaveOtherScope(baseUrl: string, scope?: string) {
  const page = splitScopedBaseUrl(baseUrl);
  return page.scope === scope ? baseUrl : page.baseUrl;
}

function getPage(baseUrl: string, pathname: string) {
  return pathname.slice(baseUrl.length).replace(/\/+$/, '');
}

export function showsAllScopes(baseUrl: string, pathname: string) {
  return PAGES_WITH_ALL_SCOPES.includes(getPage(baseUrl, pathname));
}

function getListOfPage(baseUrl: string, pathname: string) {
  const page = getPage(baseUrl, pathname);
  return LISTS_WITH_DETAILS.find((path) => page.startsWith(`${path}/`));
}

export function isPageOfOneScope(baseUrl: string, pathname: string) {
  return getListOfPage(baseUrl, pathname) !== undefined;
}

export function getScopeLocation({
  baseUrl,
  pathname,
  search,
  scope,
  keepsPage = !scope,
}: {
  baseUrl: string;
  pathname: string;
  search: string;
  scope?: string;
  keepsPage?: boolean;
}) {
  const page = getPage(baseUrl, pathname);
  const list = keepsPage ? undefined : getListOfPage(baseUrl, pathname);
  const params = new URLSearchParams(list ? undefined : search);
  params.delete('filter_scope');
  return {
    pathname: `${scopedBaseUrl(splitScopedBaseUrl(baseUrl).baseUrl, scope)}${list ?? page}`,
    search: params.toString(),
  };
}
