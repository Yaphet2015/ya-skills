---
name: computer-use
description: Inspect browser and Electron pages via DOM/CDP first. Use yk on macOS and Cua Driver on Windows for native windows, controls, and dialogs.
---

# Computer-use

Use this skill when a task needs a browser page or a native app on macOS or Windows.
Default to code mode for multi-step work: inspect once, execute the next
coherent segment locally, and return the result needed for the next decision.

## Default to code mode

When the host provides a code-mode tool (such as `functions.exec`), use one
invocation for a sequence of tool calls whose next steps can be decided from
structured results. Keep sequential `await`s, bounded condition waits,
assertions, and simple branches inside that invocation. A condition such as
"continue when this field exists" does not need another model turn. Avoid
one model round trip per click, field, wait, or status read.

Choose the execution surface for the target:

- Browser/Electron: orchestrate the available browser/CDP tool in code mode
  on the explicit target. Follow its supported API; use the bundled helper
  when no browser tool is available.
- Native macOS: reuse one persistent session and prefer `yk computer-use exec`
  for a multi-step segment. Use `batch` for a fixed action list; use a single
  `act` when only one action is needed. Read the
  [native exec example](references/native-orchestration.md#prefer-exec-for-multi-step-flows)
  before writing the first native flow.
- Native Windows: use Cua Driver CLI or MCP on the Windows host that owns the
  target desktop. Use `run_steps` for fixed actions and `run_script` for a
  segment that needs branches or condition waits. Follow the
  [Windows path](#native-windows-path).

Execute UI actions in order; do not parallelize input on the same target.
Check each result before dependent actions. Read fresh DOM or accessibility
state inside the code to resolve a selector, renew a token, or check an
expected condition. Keep output to a compact result, relevant receipts, and
the state needed for the next decision; avoid logging every intermediate tree.

Return to the model when the next step needs interpretation of a new image,
an ambiguous target, an unexpected state without a defined branch, or
uncertain delivery. Stop before actions outside the user's authorization.
Do not guess later coordinates or hide failures to keep a segment running.

## Shared desktop input

When the user is working on the same desktop, keep their focus, pointer, and
keyboard available. A separate app profile does not isolate desktop input;
a `background` delivery label is not proof of non-interference. Prefer CDP
and direct accessibility actions (AX on macOS, UIA on Windows).

Do not escalate to foreground activation, global input, or AppleScript
`frontmost=true` to rescue a failing background test while the user is using
the desktop. Continue independent CDP and accessibility checks and record the
affected subcheck as blocked. Run input-dependent cases on an available isolated
login desktop or test machine, or within a foreground workflow the user has
already chosen. Do not create a new environment or interrupt the user merely
to keep a test running.

## Route browser pages first

For Chromium, Electron, or another page with a DevTools endpoint:

1. Use the available browser tool first. If it exposes CDP, list targets and
   record the exact target id.
2. If no browser tool is available, read
   [references/browser-cdp.md](references/browser-cdp.md) and run the bundled
   helper. It uses only built-in `fetch` and `WebSocket` in Bun or recent Node.
3. Evaluate a small, serializable DOM summary on that explicit target. Read
   `document.title`, URL, visible text, roles, labels, form controls, and
   state that answers the question. Keep the expression and output bounded.
4. Keep page navigation, forms, clicks, and assertions on CDP. Opening one
   native dialog does not move the rest of the journey to native input.
5. Stop using screenshots once the DOM or CDP result answers the question.

Do not select the active tab by position, switch tabs automatically, launch a
browser, bring it to the front, or restart a profile. A target id from a
fresh list is part of the request. If it disappears, list targets again and
resolve it again from the task URL or title; ask only when that is ambiguous. Use native computer-use only when the page is
not reachable through DOM/CDP, the task is about a native window, or the
browser renders the relevant state only in a canvas or native chooser.

For the helper's exact output and file-input rules, read
[references/browser-cdp.md](references/browser-cdp.md).

## Native macOS path

Run the read-only check first when the runtime is new:

```sh
yk computer-use doctor
```

Discover and bind one target window:

```sh
yk computer-use apps --name Safari
yk computer-use windows --pid PID
yk computer-use session open --pid PID --window WINDOW
yk computer-use observe --session SESSION --mode auto
```

`perceive` remains available for strict snapshot output: `yk computer-use perceive --pid PID --window WINDOW --shot`. Use it when a legacy consumer needs the flat snapshot.

`observe` is the normal native inspection command. Prefer AX selectors and
fresh element tokens. Use `mode both` only when a screenshot is needed. Use a
persistent `session` to preserve the driver, tokens, and state across calls.
Use `exec` within that session for actions, local observations, and condition
waits until a model decision is needed. Read the returned observation and
verify the effect. For writable AX fields, use `setValue`; when keyboard events
are needed, address `type`/`key` to a fresh token or evidence-bound point.

For a native file chooser, distinguish an attached `AXSheet` from a standalone
`AXWindow`. Read an attached sheet through its actual parent window. See
[file chooser targets](references/native-orchestration.md#native-file-chooser-targets)
before switching the target to the chooser's separate window ID.

Visual coordinates are evidence-bound. Observe with `mode both`, look at the
exact returned image, and click only on that image's pixel coordinates. A
small detail can be inspected with `zoom` from the original capture; map its
coordinates back to the parent image before acting. Images default to at most
1280 px on the long side and 1,000,000 pixels; small images keep their size. A
stale, degraded, ambiguous, or expired observation is a reason to observe
again, not to guess or activate the window.
Image size flags do not increase AX tree completeness.

For `--activate` and foreground ownership, follow the shared desktop rule
above and the [native reference](references/native-orchestration.md#foreground-ownership).

Do not repeat an action with uncertain delivery. A `delivered` action means
input was sent; continue with observation. An `unknown` action means delivery
cannot be proved; observe first and choose a new request id or another route.
Follow the user's authorization for mutating work; do not add a new approval
step to an operation the user already requested.

## Native Windows path

Run `cua-driver doctor` on the target Windows desktop. Bind the exact PID and
HWND from `list_windows`, then read `get_window_state` for fresh element tokens.
Execute with background delivery and verify the expected window state. See
[Windows Cua Driver](references/windows-uia.md) for PowerShell examples,
native dialogs, and how to handle refusals and timeouts.

## Keep execution bounded

Reuse the current native session when the backend provides one. Reuse a
returned observation while valid. Continue deterministic checks and
branches in code mode; stop when interpretation or uncertain delivery
requires a model decision. Prefer focused DOM or accessibility summaries.
Retain default image limits and zoom or crop to the relevant region when available.

If the session is unusable or closed, confirm prior operations have settled
and cleanup has released the target before opening a fresh session to observe
current state. Never automatically replay an action with unknown delivery.

After correcting a target or input route, a repeated failure with the same
state and error is a stopping point for that route. Another attempt needs
new evidence, not another session, screenshot, or foreground toggle. Record
the error and continue independent cases. Keep command duration separate
from between-call reasoning time when investigating slowness.

## macOS setup and limits

`yk computer-use` runs on macOS arm64 and keeps screenshots under
`~/Library/Caches/ya-skills/computer-use/` unless `--out-dir` is supplied.
The Cua Driver is loaded lazily by desktop paths. Use `yk computer-use <command> --help` for runtime details.
