# Browser-first CDP route

Use this reference for Chromium, Electron, or another page with a Chrome
DevTools Protocol endpoint. Prefer the installed browser tool if one exists;
the bundled helper is a small fallback for discovery and DOM
inspection.

## Discover and bind one target

The helper uses built-in `fetch` and `WebSocket`; it needs no npm package,
daemon, browser launch, tab switch, frontmost change, or profile restart.
From the installed `computer-use` directory, run it with Bun or Node.js 22+.

```sh
bun ./scripts/browser-cdp.mjs targets \
  --endpoint http://127.0.0.1:9222
```

The result is a bounded JSON array. Each entry contains `id`, `type`, `title`,
`url`, and, when available, `webSocketDebuggerUrl`. Pick the exact `id` from
this result. Do not pick the first tab or infer the front tab. If the target
is gone, discover again.

Evaluate only against that explicit id:

```sh
bun ./scripts/browser-cdp.mjs eval \
  --endpoint http://127.0.0.1:9222 \
  --target-id TARGET_ID \
  --expression '({title: document.title, url: location.href, text: document.body?.innerText?.slice(0, 4000) ?? ""})'
```

In Windows PowerShell, set `$targetId` from `targets` before running `eval`.
Use the endpoint already exposed by the target.

```powershell
node .\scripts\browser-cdp.mjs targets --endpoint http://127.0.0.1:9222
node .\scripts\browser-cdp.mjs eval --endpoint http://127.0.0.1:9222 --target-id $targetId --expression '({title: document.title, url: location.href, text: document.body?.innerText?.slice(0, 4000) ?? String()})'
```

The result is `{target, result}`. `Runtime.evaluate` uses
`awaitPromise: true` and `returnByValue: true`; return serializable summaries,
not node handles or whole HTML. `eval` fails when `--target-id` is missing, unknown, or has no debugger WebSocket. It never selects another target.

`Runtime.evaluate` can execute arbitrary JavaScript; `userGesture: false` is not a read-only guarantee. Use inspection expressions by default and send a DOM mutation only when the task authorizes that action. A timeout does not prove that a mutation did not run; re-observe before deciding.

Requests have bounded defaults: 2 seconds, at most 10 seconds when explicitly
raised, 32 KiB of output, and 16 KiB of expression text. Use
`--timeout-ms` and `--max-output-bytes` only when the task needs a larger
bounded budget. Oversized responses fail with `cdp_output_limit`; they are not
silently truncated.

The helper exposes only `targets` and scoped `Runtime.evaluate`. Use the
browser tool or its CDP command surface for actions that need DOM node ids,
events, or file transfer. It is intentionally not a browser automation
framework.

## Run a segment in code mode

After binding the target and inspecting its controls, use the browser tool's
code-mode surface, or orchestrate its supported calls in one host code-mode
invocation. Keep a sequence such as fill fields, submit, wait for an expected
DOM condition, and read the result in that invocation. Use sequential awaits
for actions and bounded waits for page state; do not return to the model just
to decide whether a known selector exists or a button is enabled.

Query DOM state again inside the code when navigation or rendering replaces
nodes. Continue only when the expected state matches; return a compact DOM
summary when it does not. A missing or ambiguous control, a new visual
question, or a timed-out mutation ends the segment before dependent input.
Preserve the explicit target binding through the flow.

With the bundled helper, use a bounded async `Runtime.evaluate` expression
for checks within the current document, or import `evaluateTarget` into a
local script for sequential calls. Return serializable results. A navigation
can destroy the evaluation context: use the browser/CDP tool for that flow
or end the segment and re-observe the bound target before further actions.

## What to inspect

Ask the page for the smallest state that answers the question:

- title, URL, and visible text;
- headings, buttons, links, labels, and their disabled/selected state;
- form controls, their names, types, values that are safe to read, and
  validation state;
- a short list of matching nodes with stable attributes.

Once this answers the page question, stop taking screenshots and repeating
the check through native accessibility. Use native computer-use for an actual
native window, an inaccessible/canvas-only surface, or a browser chooser whose
native behavior is the subject of the test.

## File inputs

When a browser tool or CDP client provides a DOM node id, set a file input with
the CDP `DOM.setFileInputFiles` command and the intended absolute path. Keep
the path explicit and verify the page state afterward. The small helper in
this skill does not implement arbitrary CDP commands.

Use a native file dialog only when the user is testing the native chooser or
the browser exposes no usable file-input/CDP path. Electron's native
`dialog.showOpenDialog` is not a DOM file input; `DOM.setFileInputFiles`
cannot populate it. Do not inject application state or call internal IPC as a
substitute for UI proof. If a test uses a dialog-result fixture, label that
coverage separately from a real native chooser journey.

A visible chooser is a native segment. Handle it with
[macOS AX](native-orchestration.md#native-file-chooser-targets) or
[Cua Driver on Windows](windows-uia.md#native-file-dialogs) under the shared desktop
input rule, then return to the same CDP page.
If that segment is blocked, continue independent page checks without
claiming the chooser-dependent cases passed.

## Failure and fallback

Classify a failed CDP request before changing routes:

- endpoint unavailable or target missing: discover again and resolve by the task URL or title; ask only when the match is
  ambiguous;
- DOM result incomplete because the content is a canvas, shadow boundary, or
  native child window: use native accessibility or a fresh image observation
  for that region;
- page navigation changes the target: list targets and bind the new id;
- timeout or output limit: reduce the expression and returned fields first.

Do not brute-force ports, relaunch the browser, activate a window, or retry a
timed-out mutation blindly. A fresh target list and a smaller read are safe
next steps; a visual action still needs fresh image evidence.
