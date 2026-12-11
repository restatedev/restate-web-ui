# data-access-admin-api

This library was generated with [Nx](https://nx.dev).

## Running unit tests

Run `nx test data-access-admin-api` to execute the unit tests via [Vitest](https://vitest.dev/).

## Server meta and feature flags

The server's `/version` response (version, `features` and the optional
`query_engine`) is cached as the **meta** query (`['meta', baseUrl]`,
`metaQueryOptions` in `src/lib/api/meta.ts`). `getEnabledFeatures` turns it
into the enabled feature names: every `features` entry that is `true`, plus
`query_engine.stats_tables` when the server reports it `true`. When the server
reports `query_engine.stats_tables` at all, it alone decides whether the stats
tables are read: `track_status_gauges` is then left out of the names, so it
only decides for older and custom builds that don't send `query_engine`.

The query engine picked in Restate UI Labs (`setQueryEngine` in
`@restate/util-feature-flag`) goes to the server as `X-Restate-Query-Engine` on
`/query` and `/query/*`. On servers that report `query_engine.default_engine`
(1.8.2 and newer), `getEnabledFeatures` also folds it into the names: V2 adds
`query_engine_v2_default`, V1 removes it, so features that depend on the
default engine follow the pick. Older servers ignore the header, and their
names stay as they are.

Deployment tags (1.8.2 and newer) are split into separate capabilities, so older
servers and servers without `experimental-enable-deployment-tags` keep their
behavior. `getDeploymentCapabilities` reads `/version`: Admin API v6
(`max_admin_api_version >= 6`) supports deleting a drained deployment without
`force`, and the `deployment_tags` feature on v6 supports tagging, promoting and
draining. The same `information_schema.columns` probe that finds the stage
columns adds `sys_service_deployment.table` when `sys_service_deployment` has
`tag` (the service catalog then reads every route, not only the default one,
and drained deployments count a deployment as routed when any tag leads to it)
and `sys_invocation_status.deployment_tag` when invocations record their tag
(the invocation list then reads and filters `deployment_tag`).

Two consumers read the names, at different times:

| Consumer                                                                                     | When it reads meta                                                                                          | What it does with it                                                                                                                                                                                                                   |
| -------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Request middleware (`middleware.ts`)                                                         | Per `/query/*` request, via `ensureQueryData` — **waits** for `/version` the first time a `baseUrl` is seen | Sets `x-restate-version`, `x-restate-features` and `x-restate-ui-features` (UI flags whose server feature is on, `getEnabledUiFeatures` in `uiFeatures.ts`). The in-browser query handlers pick tables from these headers.             |
| Hooks (`useFeatures`, `useQueryHandlerFeatures`, e.g. `useCanSummarizeInvocationsFromStats`) | At render, via `useQuery` — **does not wait**; returns the placeholder until meta resolves                  | Decides which requests to send (e.g. one stats-backed `view: all` instead of stages + breakdowns + inbox). `useQueryHandlerFeatures` builds the same feature set the handlers will see (server features + `ui:` flags), so both agree. |

Caching (`apps/web-ui/app/root.tsx`):

- `setMetaFallback({ version: '9999999.0.0' })` is the placeholder: a version
  but **no features**.
- `setMetaPersister(...)` persists meta in `localStorage` (`restate-meta*`,
  30 days, refetched on restore).

Consequence: on the **very first load** for a `baseUrl` (nothing persisted
yet) hooks render once with no features and may pick the non-stats/non-index
plan, then re-render with the real features and send the right requests. The
handlers still answer the early requests correctly, because the middleware
waited for `/version`; the cost is a few redundant reads, once. Measured on
the invocations page with a service filter: first load 4 `sys_service_stats`
reads, every later load 1. We accept this rather than gating hooks on
`isPlaceholderData`.

When adding a hook that branches on server or UI features, read them through
`useFeatures` / `useQueryHandlerFeatures`, and keep the decision in a pure
function shared with the query handler (e.g. `canSummarizeInvocationsFromStats`)
so the hook and the handler cannot disagree.
