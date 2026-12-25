# Naming

## npm packages

The public package family belongs to the `@deepseek-ai` scope and uses the `node-addon-system` package prefix; platform packages append platform information only:

```text
@deepseek-ai/node-addon-system
@deepseek-ai/node-addon-system-<platform>
```

Platform suffixes carry OS and CPU. Linux libc variants live inside the same platform package and are declared in `prebuilds.json`.

## Binaries

The Linux executables are `bin/landlock-run` and `bin/subprocess-exec`. The Node-API addon is `system.node`: `bin/glibc/system.node` and `bin/musl/system.node` on Linux, `bin/system.node` on macOS.

## Environment variables

The `NALR_` prefix (Node Addon Landlock Run) is reserved for build/test orchestration:

```text
NALR_REQUIRE_LANDLOCK   test-only: an unenforcing kernel fails instead of skipping
```

Entry packages, `landlock-run`, and `system.node` read NO environment variables — a runtime safety rule ([AGENTS.md](../AGENTS.md)), not a naming convention. `subprocess-exec` reads only `DSH_SUBPROCESS_RUNNER`, the request locator that the Harness sets for each launch ([contract](subprocess-exec-contract.md#invocation)); it selects no binary. Do not include the npm scope in environment variable names.

## C symbols

Each executable is a single C file with static linkage; there is no exported symbol namespace. Kernel UAPI constants keep their kernel names prefixed `LL_` where locally defined.
