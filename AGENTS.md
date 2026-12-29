# Agent Guidelines for Restate Web UI

## Commands

- **Dev**: `pnpm dev` serves `localhost:4300/ui/` and proxies the admin API to a Restate server on `localhost:9070`. Set `UI_PORT` and `ADMIN_PROXY_TARGET` to change them. The script also sets `MIMALLOC_PURGE_DELAY`, `ROLLDOWN_WORKER_THREADS` and `RAYON_NUM_THREADS`, so Rolldown gives back the memory of its first dependency pre-bundle (rolldown/rolldown#9330), and `MallocSpaceEfficient`, so macOS malloc gives back the memory the dev server frees. They override the shell. It also puts `--conditions=development` in front of the shell's `NODE_OPTIONS`, so `react-router dev` runs in its first process instead of restarting itself into a second one
- **Server with data**: `pnpm dev:server` starts a real Restate server on `localhost:9070`, where `pnpm dev` looks for it, with calls in every state (running, retrying, paused, suspended, scheduled, waiting for a lock, succeeded, failed, cancelled, killed). It takes a name from `servers.json` (see Supported Restate versions below) and a port: `pnpm dev:server 1.8.2-engine-v2 --port 9170`. It listens only on this computer and uses that port and the next five. Ctrl+C stops it and deletes its data
- **Worktrees**: each git worktree needs its own `pnpm install` and its own `UI_PORT`, e.g. `UI_PORT=4301 pnpm dev`. Several worktrees can share one Restate server
- **Build**: `pnpm build` writes `dist/apps/web-ui`; `pnpm preview` builds and serves the production build
- **Test**: `pnpm test` runs every unit test, as CI does (there in three shards). Add a path to run less, e.g. `pnpm test libs/ui/button` or a single spec file, and `--watch` for watch mode. The root `vitest.config.ts` runs the libs listed in `nodeSpecs` in Node and all other libs in jsdom, always in UTC. Libs have no config of their own, so import a setup file in the spec that needs it
- **Typecheck**: `pnpm typecheck` checks the whole repo as one program with the root `tsconfig.json`, in about 2 s. There are no per-lib tsconfigs and no project references
- **Lint**: `pnpm lint`, or `pnpm oxlint <path>` for less
- **Before you push**: `pnpm lint`, `pnpm typecheck` and `pnpm format:check` check the whole repo in a few seconds, as CI does; `pnpm e2e` runs the E2E tests
- **Storybook**: `pnpm storybook` serves the component catalog on `localhost:6006` (set `STORYBOOK_PORT` to change it); `pnpm storybook:build` builds it into `dist/apps/storybook`. Stories live in `apps/storybook/src`, one file per component family
- **Storybook tests**: `pnpm test apps/storybook` renders every story in jsdom, like the other unit tests, runs its `play` function and checks the result with axe. A render error, a failed `play` or an axe violation fails it. `OPEN_FINDINGS` in `apps/storybook/stories.spec.tsx` skips a known finding's rule only in the story files where it still fires. jsdom has no layout, so a story whose `play` needs real sizes takes `tags: ['!test']`
- **Design system report**: `pnpm run design-system-report` counts the calls that restyle a shared component through a literal `className` string; computed values, such as a `tv()` call, aren't counted. With `--base <ref>` (for example `pnpm run design-system-report --base origin/main`) it also counts them at the merge base and exits 1 when the total went up, naming the components; a one-for-one swap between components passes. It scans `libs` and `apps/web-ui/app`. To report on an app that uses these libs from another repo, run `node <this repo>/scripts/design-system-report.mjs --base origin/main <folders>` from that repo's root: the folders, relative to it, replace the defaults. CI runs it with `--base origin/main` in the Static Analyzis job and adds the report to its summary
- **E2E**: `pnpm e2e`. It builds the app and tests the production build. If a server already runs on `UI_PORT` (default 4300), it tests that one instead, so in a worktree set `UI_PORT` to that worktree's dev server or to a free port
- **E2E on real servers**: `pnpm playwright test -c apps/web-ui-e2e/playwright.real-server.config.ts`. The tests above answer the admin API with mocks, so they can't notice SQL that a server rejects or answers wrongly; these can. The run builds the app, starts every server in `apps/web-ui-e2e/real-server/servers.json` from npm (no Docker) on ports 4800 and up, and gives each the same small set of calls from `real-server/seed.ts`. Every test also fails when a `/query` request fails. Put `E2E_SERVER=1.8.2-engine-v2` in front to start and test only that server, and add a file name or `-g '<title>'` to run less. Set `E2E_FIRST_PORT` when the ports are taken
- **SQL on real servers**: `real-server/explain.spec.ts`, part of the run above, repeats the specs of `libs/data-access/query` with `EXPLAIN_ON=<admin URL>`. The specs still get their mocked answers, but the server also plans (`EXPLAIN`) every statement they build, so an unknown column, a wrong type or anything else this version can't plan fails the spec that built it. A server skips statements built for features it doesn't have. 1.8.1 and 1.8.2 stop planning at an ID they can't read, so made-up IDs in the specs (`inv_1`, `vq_1`, `mut_1`) are replaced with real ones first. To check while you write a query: `pnpm dev:server`, then `EXPLAIN_ON=http://127.0.0.1:9070 pnpm vitest run --project node libs/data-access/query`
- **Supported Restate versions**: `apps/web-ui-e2e/real-server/servers.json` is the list, and CI runs one job per entry. Add an entry when a new server version comes out; pnpm installs it from the third day after its release. `features` turns on experimental ones, and the run fails if the server doesn't report them in `/version`. To drop a version, delete its entry, then the code only it needed (`libs/data-access/query/src/lib/uiFeatures.ts`) and its row in `libs/data-access/query/AGENTS.md`

## Libraries

Libs live in `libs/<type>/<name>`, where `<type>` is `ui`, `features`, `data-access` or `util`. Each lib is a workspace package named `@restate/<type>-<name>`: a `package.json` and `src/index.ts`, nothing else. All dependencies live in the root `package.json`.

- **New lib**: `pnpm new-lib ui/<name>` creates `libs/ui/<name>` and links it as `@restate/ui-<name>`. If its specs need no DOM, add the lib to `nodeSpecs` in `vitest.config.ts`
- **Layers** (`no-restricted-imports` in `.oxlintrc.json`): `util` libs import only `util`; `ui` imports `ui` and `util`; `data-access` imports `data-access` and `util`; `features` imports any lib. Old imports that break this carry an `eslint-disable` comment; don't add new ones. `import/no-cycle` rejects import cycles. `pnpm build` fails with `INEFFECTIVE_DYNAMIC_IMPORT` when a lib loaded with `import()` also has a static import, which puts it back into the main bundle: remove the static import

## Code Style

- **Package manager**: pnpm. Every lib in `libs/*/*` is a workspace package with no dependencies or scripts of its own; all dependencies live in the root `package.json` (add them with `pnpm add -w`). pnpm links the libs into the root `node_modules` through `publicHoistPattern` in `pnpm-workspace.yaml`, so don't list them as `workspace:*` dependencies
- **TypeScript**: Strict mode enabled, use `noUncheckedIndexedAccess`.
- **Imports**: Import libs by package name (`@restate/ui-*`, `@restate/features-*`, `@restate/data-access-*`, `@restate/util-*`). There are no tsconfig path aliases
- **Formatting**: oxfmt (`.oxfmtrc.json`) with single quotes, trailing commas, Tailwind class sorting; run `pnpm format`
- **Linting**: oxlint (`.oxlintrc.json`); `tools/oxlint-plugin-restate.js` enforces the `tv()` className rule, bans Tailwind palette colors (`restate/no-palette-colors`), bans the `group-has-*` and `peer-has-*` variants, whose CSS is slow in Chrome (`restate/no-slow-has-variants`) and requires a name on icon-only buttons and links (`restate/icon-button-label`)
- **Styling**: Tailwind CSS, use `tv()` from `@restate/util-styles` for component variants. Never use string interpolation for dynamic Tailwind classes (e.g., `${isVoid ? 'text-subtle' : 'text-muted'}`). Always use `tv()` with variants instead.
- **Colors**: only role tokens from `@restate/util-styles/theme.css` (`bg-surface`, `text-muted`, `border-default`, `bg-danger-subtle`, …), never palette classes (`bg-gray-100`) or `var(--color-*)`. Before styling UI, read `libs/util/styles/DESIGN.md` for which token to use when and the common recipes. The dev server renders every token at `/ui/design-system`, and Storybook shows every shared component
- **Wording**: user-facing text (labels, headings, dialogs, errors) uses the terms in `TERMINOLOGY.md`, which match the admin API, CLI and docs. Rename a term only as its last section says
- **Components**: React 19, React Aria Components for UI primitives. Before building or changing UI, read the root `DESIGN.md`: which `@restate/ui-*` component does which job, the prop naming rules, and the rule that `className` only places a component. New components take `ref` as a plain prop; existing `forwardRef` components stay until you touch them
- **Types**: Define props interfaces explicitly, use `PropsWithChildren` when needed
- **Testing**: Vitest + Testing Library, test files use `.spec.tsx` suffix, `.spec.ts` without JSX
- **SQL queries**: before you write, change or review a query to the Restate server, read `libs/data-access/query/AGENTS.md`: which table answers what, how the supported servers differ, and the mistakes we already made
- **Names with dots**: service names, object keys, workflow IDs and scopes can contain dots. When you write or review code that takes one (a route, a link, a query), check it with a name like `acme.Cart`. In-browser query routes (`libs/data-access/query/src/lib/query.ts`) capture them with `*param`, because `:param` stops at a dot and the request fails with 501 or matches another route; `query.spec.ts` checks every route for this
- **Comments**: NEVER add comments unless explicitly requested by the user
- **Code reuse**: Avoid duplication. When creating similar hooks or components, look for opportunities to reuse existing logic (e.g., if two hooks fetch from the same endpoint, use one hook and access the full response data).

## API Types

- **Regenerate types**: After modifying OpenAPI schemas in `libs/data-access/admin-api/src/lib/api/*.json`, run `pnpm generate-api` to regenerate TypeScript types.

## Releasing

- **Trigger**: `.github/workflows/release.yml` publishes `v<version>` on any push to `main` or a `release-*` branch whose `package.json` `version` has no GitHub release yet, then opens a PR in `restatedev/restate-web-ui-crate`.
- **Releasing an older commit**: Push the version bump on a `release-<version>` branch created from that commit, then cherry-pick the release commit to `main` once the release is published.
- **Branch names**: Only use the `release-` prefix for branches meant to publish a release.
- **Reference doc**: Follow the Releasing section in `README.md`.
