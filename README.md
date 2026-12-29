# Restate Web UI

This repository is for Restate Web UI.

## Getting started

- This repository uses [`pnpm`](https://pnpm.io) as the package manager. If you are not contributing to the project, you do not need to install `pnpm`.

```sh
# Install dependencies
pnpm install
```

- Scripts in the root `package.json` run everything:

```sh
# Start a Restate server on localhost:9070 with calls in every state
pnpm dev:server

# Run the web ui app in dev mode (proxies the admin API to a Restate server on localhost:9070)
pnpm dev

# Run all unit tests, or only the button's in watch mode
pnpm test
pnpm test libs/ui/button --watch

# Check types, lint and formatting
pnpm typecheck
pnpm lint
pnpm format:check
```

## Releasing

The [release workflow](.github/workflows/release.yml) runs on every push to `main` or to a `release-*` branch. If the `version` in `package.json` has no GitHub release yet, the workflow:

1. Builds the web UI and publishes the `v<version>` release, marked as latest, with `ui-v<version>.zip` attached.
2. Opens a PR in [restate-web-ui-crate](https://github.com/restatedev/restate-web-ui-crate) that updates the crate to the new assets. Merge it yourself.

If the version is already released, the workflow does nothing.

### Release from `main`

Open a PR that bumps `version` in `package.json` and merge it.

### Release from another commit

To release a commit other than the tip of `main`, for example to leave out a change that has already merged, bump the version on a `release-<version>` branch created from that commit:

```sh
git switch -c release-<version> <commit>
# set "version" in package.json to <version>
git commit -s -am "Release <version>"
git push -u origin release-<version>
```

Once the release is published, cherry-pick the release commit into a PR to `main`, so that `main` carries the released version. When that PR merges, the workflow sees that the version is already released and does nothing.

Any push to a `release-*` branch can publish a release, so don't use that prefix for other branches.

## Important Packages

- [Web UI App](apps/web-ui/README.md)
- [Admin Api Client](libs/data-access/admin-api/README.md)
