# computer-use

## Browser-first route

For Chromium, Electron, and other web pages, inspect the page through the browser tool or CDP before taking desktop screenshots. List targets, bind the exact target id, and run a small scoped DOM evaluation. Stop when the DOM answers the question. Do not choose the first tab, switch tabs automatically, launch/restart a browser profile, or change the frontmost app.

The installed fallback helper uses built-in Bun/Node `fetch` and `WebSocket`:

```sh
bun .agents/skills/computer-use/scripts/browser-cdp.mjs targets --endpoint http://127.0.0.1:9222
bun .agents/skills/computer-use/scripts/browser-cdp.mjs eval --target-id TARGET_ID --expression '({title: document.title, url: location.href, text: document.body?.innerText?.slice(0, 4000) ?? ""})'
```

Both operations have bounded time and output. The helper returns a target list or `{target,result}` and never auto-selects a tab. Use `DOM.setFileInputFiles` through the browser/CDP tool when available; use a native chooser when its native behavior is under test or no usable file-input/CDP path exists. The [CDP guide](../skills/computer-use/references/browser-cdp.md) includes PowerShell examples and links to both native chooser workflows.

## Windows native route

Copy the full [`skills/computer-use`](../skills/computer-use/) directory into
the Windows agent's skill directory and install Cua Driver on that machine.
The skill calls Cua Driver CLI or MCP directly. Identify the window with
`list_windows`, read fresh element tokens with `get_window_state`, and use
`run_steps` with `observe` to act and verify. See the
[Windows Cua Driver guide](../skills/computer-use/references/windows-uia.md).

## Runtime reference

Drive any macOS desktop app (native, Electron, Chromium) from the `yk` CLI
with background-first input delivery and AX perception. Installed with
`yk install computer-use`; every capability is also a plain command:

```sh
yk computer-use doctor
yk computer-use apps [--name TEXT]
yk computer-use windows --pid PID
yk computer-use perceive --pid PID [--window ID] [--shot] [--out-dir DIR]
yk computer-use observe --pid PID [--window ID] [--mode auto|ax|image|both] \
    [--max-dimension N] [--max-pixels N] [--select-text T [--select-match exact|contains] [--select-role R]]
yk computer-use act --pid PID [--window ID] [--format observation|legacy] [--modifiers MOD[,MOD]] ACTION   # --click-text/--click-contains [--click-role] | --click-x/--click-y --observation ID | --set-value VALUE --element-token TOKEN | --type | --key | --scroll
yk computer-use batch --pid PID [--window ID] --file steps.json --request-id ID
yk computer-use zoom --observation UUID --region X,Y,W,H [--session ID] [--out-dir DIR] \
    [--max-dimension N] [--max-pixels N]
yk computer-use session open --pid PID [--window ID] [--idle-timeout-ms N (<=120000)]
yk computer-use session status --session ID
yk computer-use session cancel --session ID --request-id REQUEST
yk computer-use session close --session ID
yk computer-use observe|batch|act --session ID ...   # reuse the session's driver
yk computer-use exec --session ID --file flow.js --request-id ID [--timeout-ms N] [--max-actions N]
# common flags for perceive/act: --shot, --out-dir DIR, --activate (explicit), --audit-foreground
```

On macOS, `observe` returns `{schemaVersion: 1, target, observation}` with AX
data under `observation.ax.elements` and the id at `observation.id`. `act`
defaults to the compatibility shape and accepts `--format observation|legacy`.
Use `--key KEY --modifiers MOD[,MOD]` for shortcuts.

The agent-facing usage guide lives in the skill itself
(`skills/computer-use/SKILL.md`); this page covers install/runtime facts.

## Requirements

- The native `yk computer-use` commands require macOS arm64 and macOS 13+
  (driver requirement). On other platforms these commands return
  `unsupported_platform`.
- The Cua Driver SDK runs inside the `yk` Bun runtime for one-shot
  commands. The adapter explicitly sets `embedded: true` to keep the driver
  in-process and bypass installed daemons. Persistent sessions manage one private
  driver worker themselves; users install no Node runtime, daemon, or extra
  dependency.
- Accessibility + Screen Recording must be granted to the program that runs
  `yk` (usually your terminal app). `doctor` reports the read-only status and
  prints the exact grant steps; it never opens permission dialogs itself.

## Background input and desktop use

The adapter explicitly requests `delivery_mode: "background"` for click,
type, key, and scroll. On supported targets, the driver addresses the background
process/window/control without changing the user's frontmost app or real cursor.
Synthetic events can be targeted background input; their presence alone does not
prove user interference. Unsupported surfaces can refuse or report an unverified
effect. yk preserves that result and never automatically retries in the foreground.
Use `--activate` only for an explicitly requested foreground operation.

For an attached macOS file chooser, observe its parent window and address the
nested `AXSheet` controls through their tokens. Cua Driver 0.35.4 supports
these actions through the parent target. Observing the sheet's separate native
window ID can still return `ax_window_unresolved`.

Type and key input can address a fresh AX token directly. For a visual target,
the driver can focus and type/press in one call after yk validates and maps the
observed coordinates. Prefer a persistent session so observations and tokens use
the same driver:

```sh
yk computer-use observe --session SESSION --mode ax
yk computer-use act --session SESSION --type "hello" --element-token TOKEN --format observation

yk computer-use observe --session SESSION --mode both
yk computer-use act --session SESSION --type "hello" --input-x 120 --input-y 80 --observation UUID --format observation
```

The same addressing flags work with `--key`. A batch action accepts
`input: {elementToken: TOKEN}` or `input: {point: {observationId: UUID, x, y}}`.
The script forms are `computer.type(text, before?, input?)` and
`computer.key(key, modifiers?, before?, input?)`; both return driver metadata.
Coordinate inputs use the same single-use image evidence and checks as clicks.

One-shot `act` includes `actionResult` when the driver supplies metadata; batch
and exec receipts include `result`. These carry `route`, `effect`, `delivery`,
`escalation`, and a refusal `error.code`. Application text from raw SDK summaries
and evidence details is omitted. `delivered` describes input dispatch, while
`effect: "unverifiable"` means the application effect still needs observation.
A driver `effect: "refused"` is `not_delivered` and stops the batch, even when
its SDK wrapper reports `isError: false`. An escalation is advice for the next
decision, never permission for an automatic foreground retry.

## Strict AX value writes

`Computer.setValue(target, elementToken, value)` and CLI
`act --set-value VALUE --element-token TOKEN` use the generic SDK
`set_value` operation. The adapter passes the target pid, the snapshot element
token, and the value. It does not call `typeText` or inject keyboard events.
The host returns success only for a structured result with
`route: "accessibility"` and `effect: "confirmed"`; another route or an
unverifiable result poisons the session. The token must come from a fresh AX
observation of the same target. This is a capability for controls with a
writable AXValue. It does not establish support for arbitrary web content or
custom controls.

## Where evidence goes

Screenshots and failure dumps default to
`~/Library/Caches/ya-skills/computer-use/` (dir `0700`, files `0600`).
Override per-run with `--out-dir`; pass the same directory to `observe` and
the subsequent coordinate `act` so both commands use the same observation store.
Nothing is written into the skill install
directory, the yk install prefix, or your project.

## Output contract

Batch actions and persistent `exec` steps use the macOS driver's
`post_action_wait: "none"`. The driver returns after input delivery without
waiting up to 300 ms for its window-change report; its background watch and
focus protection continue. Use explicit `computer.wait` conditions and the
final observation to verify readiness. A delivered receipt still does not
prove the application operation succeeded. Direct single actions retain the
driver's normal report wait.

Native observations retain `title`, `description`, `placeholder`, `subrole`,
and `selected` on AX elements. Batch/exec selectors can specify `subrole`
(for example `AXSearchField`) alongside `role`; text matching checks labels,
titles, descriptions, placeholders, and values. Exactly one observed match
is required for clicks and element conditions.

An AX projection with `elementsComplete:false`, equal indexed total/returned
counts, and no degraded/truncated flag is usable positive evidence. Its
`complete` flag remains false: it cannot establish that a control is absent.
`auto` avoids an extra screenshot for this view, and element existence/value
conditions can use a positive match. Missing metadata, unequal counts, real
truncation, degradation, and observed duplicate matches do not satisfy these
conditions. Screenshots used as coordinate evidence remain PNG.

- Success: one JSON document on stdout (`apps`, `windows`,
  `{pid, windowId, title, elements, screenshot?}` for perceive/act,
  `{schemaVersion: 1, target, observation}` for observe, and
  `{schemaVersion: 1, target, result}` for batch with per-step receipts:
  `delivered` / `not_delivered` / `unknown` / `satisfied` / `not_run`).
- Failure: non-zero exit; post-driver failures print a JSON body with
  `error.code` / `error.message` (e.g. `degraded_snapshot`,
  `post_action_observe_failed` with `actionDelivered: true`,
  `action_refused`, `command_timeout` with `actionOutcome: "unknown"`,
  `batch_failed` / `batch_interrupted`, `stale_observation`,
  `request_conflict`).
  Input-validation failures print plain text + usage.
- windowId values are decimal strings (they exceed `Number.MAX_SAFE_INTEGER`);
  pass them back verbatim.
- Observations are single-use evidence for visual clicks. The original PNG
  stays on disk for cross-command use. Before dispatch, yk checks the 60s
  age limit and compares the window geometry and a fresh PNG in memory.
  On macOS, the click carries the fresh PNG's one-use Cua Driver capture ID.
  `observationId` remains the public UUID and any delivered input invalidates it.
- Native SDK errors are `not_delivered` only when a structured code proves
  rejection before input dispatch. Unclassified `DriverError.Tool` failures and
  cancellation after dispatch are `unknown`; they stop further session input.
- Sessions hold an application-level target lease: a second session (or a
  single-step act) on the same app pid is refused while the lease is alive.
  Unknown native delivery marks the session `unusable` and KEEPS the lease —
  explicit close ends the host control plane but does not clear an unresolved
  delivery verdict or prove that the target application's callback has finished.
- exec scripts are trusted local JavaScript. The host commits the terminal
  result and explicit JSON state together after worker cleanup, delivery checks,
  and result-size validation. A failed final observation can still leave valid
  script state committed; check `stateCommitted` separately from `status`.
  New hosted commits use versioned immutable records in the session's
  `state/transactions/` directory. `state.json` and historical snapshots are
  derived from those records; legacy session state remains readable. Recovery
  verifies the request hash and state version before returning a saved result,
  and never repeats desktop actions. Corrupt records or snapshots are refused.
  Generated script API:
  `skills/computer-use/references/api.d.ts`.

## Distribution layout (Homebrew)

The release tarball ships `yk` plus `runtime/computer-use/node_modules/`
(SDK + darwin-arm64 native `.node`/`.dylib`, ~52 MiB). The compiled binary
locates that directory beside its realpath'd executable and loads the SDK at
runtime — packaged installs never depend on a source checkout, `NODE_PATH`,
or the current working directory's `package.json` (the
`--compile-autoload-package-json` flag is covered by the hostile-cwd test in
`tests/computer-use-packaging.test.ts`, which runs wherever the packaged
binary exists).

## Verification status

- Unit/behavior tests: `bun test` (input validation, lifecycle, deadlines,
  selection, privacy, stale-token retry, packaging).
- Real read-only checks on this machine (2026-09-13): doctor (same-process
  driver, permissions), apps, windows, perceive with screenshot, ambiguity
  refusal, degraded-snapshot refusal.
- Real Background coordinates through the packaged session/exec path now
  reach an AX-hidden canvas without making the fixture key/main or changing
  the frontmost app during the action. Window-movement and expired-evidence
  refusals also passed. Full native acceptance remains incomplete, including
  the fixed native cancellation case while the desktop is locked; see
  `docs/verification/2026-09-16-native-acceptance.md`.

### Image budgets and local zoom

Observation images default to a 1280 px long side and 1,000,000 pixels. These
are independent upper bounds: smaller images reuse the original file and never
upscale. `auto` chooses AX/image channels independently of these limits. Batch,
exec, and observation-format act follow-up images share the defaults; legacy
snapshots retain their behavior.

Zoom crops `image.originalPath` using a region in the parent observation's sent
full-image pixels. It reads local evidence without a session socket or native
SDK. The returned effective region accounts for source-pixel rounding. Convert
zoom-local points with `x = region.x + u * region.width / image.width` (and the
equivalent Y formula), then act with the parent id and full-image coordinates.
Zoom keeps the parent's capture time and 60-second TTL. See the
[native reference](../skills/computer-use/references/native-orchestration.md#image-budget-and-zoom)
for output fields and flags.
