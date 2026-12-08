# Cua Driver on Windows

Use Cua Driver for native Windows controls and dialogs. Use
[DOM/CDP](browser-cdp.md) for browser and Electron page content.

## Setup

Use Cua Driver on the Windows machine and interactive user desktop that owns
the target app. Follow the [official Windows setup](https://cua.ai/docs/cua-driver/quickstart).
Use its MCP tools when connected. The PowerShell examples call the same tools
through the running Cua Driver daemon.

```powershell
cua-driver --version
cua-driver doctor
cua-driver status
```

If the daemon is unavailable, start it in the logged-in Windows user's
desktop as described in the [Windows guide](https://github.com/trycua/cua/blob/cua-driver-rs-v0.62.1/libs/cua-driver/rust/Skills/cua-driver/WINDOWS.md).
A Windows service session cannot drive the interactive desktop. Use
`cua-driver describe run_steps` or the MCP tool schema to check the
installed version's arguments.

## Discover, act, and read back

Use one named session per workflow. Repeat the name on the CLI calls so that
the driver's observations and element tokens stay in that session. Keep MCP
calls on the same connection.

Set `$session` to a fresh name. Identify one window from the returned PID,
title, and HWND. If the app has several plausible windows, narrow the target
before acting.

```powershell
$session = "form-$([guid]::NewGuid().ToString('N'))"
@{ session = $session } | ConvertTo-Json -Compress | cua-driver call list_windows

# Set $appPid and $hwnd from that result.
@{
    session = $session
    pid = $appPid
    window_id = $hwnd
    include_screenshot = $false
    full_output = $true
} | ConvertTo-Json -Compress | cua-driver call get_window_state
```

Use the observed tokens for the field and button. This example fills a field
and clicks the button in order. Check each step and the returned observation
for the expected application result.

```powershell
@{
    session = $session
    pid = $appPid
    window_id = $hwnd
    foreground_fallback = $false
    steps = @(
        @{ tool = 'set_value'; args = @{
            element_token = $fieldToken
            value = $value
            delivery_mode = 'background'
        }}
        @{ tool = 'click'; args = @{
            element_token = $buttonToken
            delivery_mode = 'background'
        }}
    )
    observe = @{ include_screenshot = $false }
} | ConvertTo-Json -Depth 8 -Compress | cua-driver call run_steps
```

Use `type_text` when the field needs keyboard input and you have a fresh
target. If the next action depends on a readback, wait for that result before
dispatching it. Use a bounded `run_script` for a local branch, wait, or loop.
Its JavaScript runs in Cua Driver's sandbox and uses its own `cua` interface.
See the [driver workflow](https://github.com/trycua/cua/blob/cua-driver-rs-v0.62.1/libs/cua-driver/rust/Skills/cua-driver/WORKFLOW.md).

- **Refusal.** Stop the segment. Check the failed step and any earlier
  steps that ran. Observe again before resolving a stale or ambiguous target.
  Leave automatic foreground fallback off. Use foreground input only for an
  authorized foreground workflow.
- **Unknown delivery.** A timeout or lost reply after dispatch can mean the
  action already ran. Stop input, wait for the request to settle when that can be
  determined, and read the current window state. Never automatically replay the
  timed-out action or the whole batch.

When the workflow is finished, end its session without stopping a shared
driver:

```powershell
@{ session = $session } | ConvertTo-Json -Compress | cua-driver call end_session
```

## Native file dialogs

After the authorized open or save action, run `list_windows` and verify
the dialog's title and owner. If the dialog has a separate HWND, read it with
`get_window_state` on that HWND before acting. If it is in the parent tree,
use the current observation of that parent window.

Set the intended absolute Windows path in the observed filename control.
Read back the value before clicking Open or Save. Check that the dialog
closed and the application accepted the file. Return to the same CDP target
for any remaining browser work.

Use a Cua Driver window screenshot for controls that UIA cannot expose.
Use coordinates from that exact image and window. Re-observe if the window
moves, changes DPI, or shows a new overlay.
