## Repository Shape
- This is a Bun + TypeScript monorepo.
- Root `package.json` owns workspace scripts and the public `yk` binary mapping.
- `packages/cli` owns the `yk` command-line entrypoint and command routing.
- `packages/core` owns shared catalog, dependency resolution, install, uninstall, target detection, and function-registry logic.
- `packages/functions-*` packages own independent `yk <domain> <action>` command implementations.
- `packages/computer-runtime` owns the Cua Driver dependency and every desktop primitive (session budgets, cleanup, privacy); `packages/functions-computer-use` and `packages/functions-computer-e2e` only orchestrate over it. The SDK import stays lazy: no native load from `list`/`install`/help paths. Compiled builds locate the SDK beside the realpath'd executable via `YA_SKILLS_COMPILED` + `runtime/computer-use/node_modules`.
- `packages/functions-computer-e2e` runs consumer `*.e2e.ts` suites in self-spawned workers (fd3 protocol, events.jsonl as the single source of truth, reports only from event reduction). Default tests must stay desktop-free; packaged closed-loop tests run only under `YK_RELEASE_TESTS=1` after `package:release`.
- `skills/` is the local skill catalog installed by `yk install`.
- `tests/` contains cross-package behavior tests.

## CLI Contract
- `yk install [skill...]` installs skills into the current working repository.
- `yk install -g [skill...]` and `yk install --global [skill...]` install skills into the user's home directory.
- Reinstalling an already installed skill overwrites that skill directory with the catalog copy.
- Install target detection applies within the selected repository or home-directory root:
  - If `.claude/skills` and `.agents/skills` both exist, install to both.
  - If only one exists, install there.
  - If neither exists, create `.agents/skills`.
- `yk uninstall <skill...>` removes requested skills from existing targets only.
- `yk uninstall -g <skill...>` and `yk uninstall --global <skill...>` remove requested skills from existing user-level targets only.
- Uninstall must not create target directories.
- Uninstall must not remove dependency skills automatically.
- Each `yk <domain>` command must live in its own `packages/functions-<domain>` package and be registered by `packages/cli`.

## Development Commands
- Install dependencies: `bun install`
- Typecheck: `bun run typecheck`
- Test: `bun run test`
- Build: `bun run build`
- Build Homebrew binary: `bun run build:binary:macos-arm64`
- Smoke test: `bun run smoke`

## Homebrew Release Contract
- Version preference: use patch for fixes and small adjustments; use minor for new capabilities or broader changes. Prefer patch/minor releases.
- Select a major version only when the user explicitly requests it. Interface, helper-command, or state-layout changes do not authorize an automatic major bump; document compatibility and migration details instead.
- Do not use major-triggering Conventional Commit markers (`!` or `BREAKING CHANGE`) unless the user explicitly requests a major release.
- Published install path is `brew tap Yaphet2015/tap && brew install ya-skills`.
- The tap repository is `Yaphet2015/homebrew-tap`.
- GitHub Releases publish macOS arm64 and Windows x64 archives named `ya-skills-v<version>-<platform>.tar.gz` plus `.sha256`.
- Both archives carry the compiled executable, `yk-release.json`, and the `skills/` catalog. The macOS archive also carries the native `runtime/` sidecar. macOS release runners gate in this order: typecheck, default desktop-free tests, `package:release`, `YK_RELEASE_TESTS=1 bun test tests/computer-e2e-release.test.ts`, build, smoke. Run `YK_UPDATE_RELEASE_TESTS=1 bun test tests/portable-update.test.ts` after packaging on both platforms.
- Packaged installs rely on `YA_SKILLS_CATALOG_DIR` pointing to the installed catalog; keep this env override working before changing catalog lookup.
- Keep `bun.lock` public-registry compatible for GitHub-hosted release runners.
- After a release, update the Homebrew formula asset URL and sha256 in the tap. Do not set formula `version`; Homebrew scans it from the GitHub release URL.

## Editing Guidance
- Use Bun workspace package imports instead of deep relative imports across packages.
- Keep shared behavior in `packages/core`; keep CLI parsing and output in `packages/cli`.
- Do not put domain command logic in `packages/cli`.
- Update README when public CLI behavior changes.
- computer-use release assets include `runtime/` beside `yk`; use `bun run package:release` (never hand-assemble) and keep both release workflows on that single packaging script.
- Prefer adding a failing test before changing behavior.
