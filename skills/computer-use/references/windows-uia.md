# Windows UI Automation

Use this route for native Windows controls and dialogs. For browser or
Electron page content, start with [DOM/CDP](browser-cdp.md).

## Setup

Run commands in PowerShell on the Windows machine and in the user session
that owns the target app. A shell on another host or in a Windows service
session cannot inspect that desktop directly. Use the existing Windows
execution surface for the task.

Check the installed Microsoft WinApp CLI and the UI commands you need.

```powershell
winapp --version
winapp ui --help
winapp ui invoke --help
```

The examples follow the WinApp CLI 0.8.0 interface. If the CLI is missing,
install the official WinGet package on the target machine.

```powershell
winget install --id Microsoft.WinAppCli --exact --source winget
```

Check `winapp ui --help` from a fresh shell after installation if the first
shell cannot resolve `winapp`. See the [installation guide](https://learn.microsoft.com/windows/apps/dev-tools/winapp-cli)
for official downloads and the [UI Automation reference](https://github.com/microsoft/winappCli/blob/v0.8.0/docs/ui-automation.md)
for command details.

## Bind a window and inspect its controls

Set `$appPid` to the known target process ID. If the PID is unknown, run
`winapp ui list-windows --json` and identify the app by process and title.
Set `$hwnd` to the exact window handle from discovery.

```powershell
winapp ui list-windows -a $appPid --json
winapp ui inspect -w $hwnd --depth 4 --json
```

Use a unique `AutomationId` or the slug printed by `inspect` or `search`.
Narrow a search with the control type or a known parent via `--root`. If a
window closes or is recreated, rediscover its HWND and confirm its owner.
If an element goes stale or matches multiple controls, inspect again before
acting. Keep large trees local and return only the relevant controls and state.

## Act and verify in one segment

Use `set-value` for an editable control and `invoke --action invoke` for a
button exposing InvokePattern. `invoke --action select`, `expand`, or
`toggle-on` can target the relevant UIA pattern. An explicit action keeps
the tool from choosing a different pattern or acting on an ancestor.

Set `$editSelector` and `$buttonSelector` from the current tree, and choose
`$expected` and `$resultSelector` from the authorized flow. This sequence
assumes the form keeps its edit and submit controls in place while editing.

```powershell
winapp ui set-value $editSelector $expected -w $hwnd --json
if ($LASTEXITCODE -ne 0) { throw 'Set-value failed. Inspect current state.' }

winapp ui wait-for $editSelector -w $hwnd --value $expected --timeout 3000 --json
if ($LASTEXITCODE -ne 0) { throw 'The expected value was not observed.' }

winapp ui invoke $buttonSelector -w $hwnd --action invoke --json
if ($LASTEXITCODE -ne 0) { throw 'Invoke failed. Inspect current state.' }

winapp ui wait-for $resultSelector -w $hwnd --timeout 3000 --json
if ($LASTEXITCODE -ne 0) { throw 'The result control did not appear.' }
```

Use a result that proves the effect, such as an exact status value or a
dialog closing. If a mutation can replace a control, resolve the next
selector from fresh UIA state inside the segment. If delivery is uncertain,
observe the current state before deciding whether another mutation is needed.

## Native file dialogs

After the authorized open or save action, list windows for the owning process
and locate the dialog by title and ownership. Inspect a separate dialog on its
own HWND. For a picker embedded in the parent tree, scope to its subtree on
the parent HWND. If the picker is hosted by another process, discover and
verify that window before binding to it.

Use the observed filename control with `set-value` and the intended absolute
Windows path. Read back the value before invoking the observed Open or Save
button. Check that the dialog closed and the app accepted the file. Return to
the original CDP target for any remaining browser or Electron page checks.

## Screenshots and input

Prefer UIA on shared desktops. `winapp ui screenshot` may restore a minimized
window or foreground it during capture fallback. Use it on an available
isolated desktop or in the user's chosen foreground workflow. Set `$imagePath`
to an output PNG path.

```powershell
winapp ui screenshot -w $hwnd --output $imagePath --json
```

`--focus` and `--capture-screen` explicitly foreground the window. An ordinary
window capture can contain separate panels for owned dialogs. If a foreground
action is authorized and UIA cannot perform it, prefer an element selector for
`click`. For `--at`, use physical screen coordinates verified against the
current HWND and window geometry. A window crop or composite uses image
pixels, and passing those pixels directly can click outside the target.
Re-observe if the window moves, changes DPI, or shows a new overlay.

For a locked or secure desktop, an inaccessible elevated target, or an
unsupported control on a shared desktop, record the blocked subcheck and
continue independent UIA or CDP checks. An input receipt alone does not verify
the app state.
