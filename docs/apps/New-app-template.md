> Paste this whole file into the instructions of a new app's Claude project. It is complete: you need no other file.
> Everything inside the app, the code and the docs is in English. Checked against Simbah Launcher 1.17.6 (December 2026).

# New app for Simbah Launcher: everything it needs to know

Simbah Launcher is a Windows app (like Steam, but only for Simbah's own apps). It lists the apps, installs and
updates them from GitHub releases, starts and stops them, shows their live status, and syncs the library between PCs.
The launcher never changes an app's code: it only works if the app follows the rules below.

Contents: 1 Checklist · 2 One name everywhere · 3 The GitHub repo · 4 Version · 5 Install · 6 The program file ·
7 Start, stop, quit · 8 Background, tray, autostart · 9 The setup and silent updates · 10 GitHub releases ·
11 How everything talks to each other · 12 SIMBAH-NOTES.md · 13 simbah-launcher.json (Ultra, status, restart,
graceful stop) · 14 Settings between PCs · 15 Secrets · 16 Before you ship · 17 Apps without an installer

---

## 1. Checklist

- [ ] One fixed app name, used everywhere (section 2). The repo is `SimonSohlberg/<app-name-in-kebab-case>`, private.
- [ ] `SIMBAH-NOTES.md` in the repo root, one entry at the top per update or release (section 12).
- [ ] One version number in one place. Numbers and dots only (`1.0.0`). Raised for every release.
- [ ] One setup exe, `<AppName>Setup.exe`, that installs, updates and repairs. Its Product version = the app version.
- [ ] Setup supports `/silent` (no window at all, never starts the app) and `/progress "<file>"`. Without `/silent` it keeps its own window.
- [ ] Uninstall registry key with a fixed name: `DisplayName`, `DisplayVersion` (= the app version), `DisplayIcon` (the app exe), `InstallLocation`, `UninstallString`.
- [ ] Program in one fixed install folder. User data in `%APPDATA%\<App Name>` or `C:\ProgramData\<App Name>`, never touched by updates.
- [ ] Main exe with a fixed name (no version, never `Setup`, `Install` or `Uninstall` in it), with the icon inside.
- [ ] Single instance: a second start brings the open window to the front.
- [ ] Closes cleanly within 5 s on a close request (or says how long it needs in `simbah-launcher.json`). Child processes end with it.
- [ ] Exit code 0 on a normal exit. A clear last line printed before a non-zero exit.
- [ ] Works when started with a hidden window. No own autostart, no silent self-update. Admin rights only if really needed.
- [ ] Every release: GitHub release `v<version>` in the app's repo with the asset `<AppName>Setup.exe` (section 10).
- [ ] No secrets in the repo, the release, the release notes, the status file or the synced settings (section 15).
- [ ] Optional: `simbah-launcher.json` for Ultra Start, live status, Restart and graceful stop (section 13).
- [ ] Optional: settings between PCs (section 14).

---

## 2. One name everywhere

Pick the app's name once, for example `Simbah Example App`, and never change it. The launcher links everything by it:

| Where | Value | Example |
|---|---|---|
| Registry key name and `DisplayName` | the name | `Simbah Example App` |
| Main exe | the name without spaces | `SimbahExampleApp.exe` |
| Setup exe and GitHub release asset | name without spaces + `Setup` | `SimbahExampleAppSetup.exe` |
| GitHub repo | the name in kebab case | `SimonSohlberg/simbah-example-app` |
| Status, stop and sync files | the name | `%APPDATA%\Simbah Launcher\status\Simbah Example App.json` |
| Data folder | the name | `%APPDATA%\Simbah Example App` |

Why the repo name matters: the launcher turns a repo name into an app name (`simbah-example-app` becomes
"Simbah Example App"; words of 1 or 2 letters become capitals, so `simbah-pc-optimizer` is "Simbah PC Optimizer").
When that matches the app's name, the launcher links the app to its repo by itself. If the repo name cannot match the
app name, the launcher needs a line in `KNOWN_REPOS` in its `main.js` (write that in `SIMBAH-NOTES.md`, section 12).

A new registry key name, `DisplayName` or exe name is a new app for the launcher: the old entry stays behind and the
library on the other PCs no longer finds it.

---

## 3. The GitHub repo

- Owner `SimonSohlberg`, **private**. (Only the launcher's own repo is public.)
- Root files:
  - `README.md`: what the app does, how to build it, how to release.
  - `SIMBAH-NOTES.md`: the shared notes between Simbah's apps (section 12).
  - A build script (for example `build.ps1` or `build_setup.py`) that builds the app and the setup, and ends by
    publishing the GitHub release (section 10).
  - `.gitignore` with build output (`bin/`, `obj/`, `out/`, `dist/`, `*.exe`, `*.zip`), `.env`, local settings files,
    keys and tokens.
  - Optional: `release-notes.txt` with what is new in this version; the publish step uses it as the release text.
- Work on a branch and merge through a pull request. The release is made from what is merged.
- Other apps of Simbah's for reference: `simbah-pc-optimizer` and `simbah-builder` (C# setup exe with `/silent /progress`),
  `chart-battle-admin` (Python app, `publish_github_release.ps1`), `simbah-trader` and `kebnekaise-trader`
  (Ultra Start, live status, graceful stop).

---

## 4. Version

- One version number, in one place in the project. Numbers and dots only, 1 to 5 parts: `1.4.0`, `0.21.356`, or a
  date like `2026.12.11.2015`. Higher means newer. Raise it for every release, never reuse one.
- The same number goes everywhere the launcher reads it: the setup exe's **Product version**, the registry
  `DisplayVersion`, and the GitHub release tag `v<version>`. If they differ, the launcher keeps offering the update or
  never offers it.
  - .NET: `<Version>1.4.0</Version>` in the .csproj or `Directory.Build.props`.
  - NSIS: `VIProductVersion "1.4.0.0"`. Inno Setup: `VersionInfoProductVersion=1.4.0`. electron-builder: `version` in package.json.
  - Check: right-click the setup exe > Properties > Details > Product version.

---

## 5. Install

- **Program files** go in one install folder that never moves: `C:\Program Files\<App Name>` (all users) or
  `%LOCALAPPDATA%\Programs\<App Name>` (per user).
- **User data** (settings, logs, saves, session counters, backups) goes outside the install folder:
  `%APPDATA%\<App Name>` or `C:\ProgramData\<App Name>`. An update never touches it.
- Register the app in Windows' list of installed apps:

  ```
  HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\<App Name>     (or HKCU\... for per-user installs)
      DisplayName     = <App Name>
      DisplayVersion  = 1.4.0          <- the same number as the setup's Product version
      DisplayIcon     = "C:\Program Files\<App Name>\<AppName>.exe"     <- the APP exe, not the setup or uninstaller
      InstallLocation = C:\Program Files\<App Name>                     <- the folder that holds the app exe
      UninstallString = "C:\Program Files\<App Name>\Uninstall.exe" /uninstall
      QuietUninstallString = "C:\Program Files\<App Name>\Uninstall.exe" /uninstall /S   <- optional, recommended
  ```

  The launcher reads `DisplayVersion` to know what is installed and `DisplayIcon` / `InstallLocation` to find the
  program. NSIS, Inno Setup and electron-builder write this key for you. The launcher's Uninstall uses
  `QuietUninstallString` when it is there (the user has already said yes in the launcher), else `UninstallString`,
  and waits until the key is gone.
- No copies: an update replaces the files in the same folder and never installs a second copy next to the first.
- The setup puts `simbah-launcher.json` next to the app exe if the app uses section 13.

---

## 6. The program file

- One main exe with a fixed name, for example `SimbahExampleApp.exe`, with the app icon inside (the launcher shows
  the exe's own icon). The launcher finds a running app by this exe name, so the running process must be this exe from
  the install folder, not a bare `python.exe` / `pythonw.exe`.
- **Setup and app must be easy to tell apart.** The launcher refuses to start any file whose name contains `setup`,
  `install`, `unins` or `updater`, or whose exe description (FileDescription) says `Setup`, `Installer` or
  `Uninstall`. So the setup and uninstaller have those words (`SimbahExampleAppSetup.exe`, `Uninstall.exe`), and the
  app exe's name and description never do.
- **Apps without their own exe** (Python, .bat, Node): best is a small exe wrapper (see `kebnekaise-trader` and
  `chart-battle-admin`). Otherwise create a Start menu shortcut named exactly `<App Name>.lnk`, with the interpreter as
  target, the arguments, and the app folder as working folder. Never point it at `python.exe` alone or at an install
  script.
- Single instance: if the app is started again, the second start tells the first to show its window and exits.
  - C#: a named Mutex `Local\<AppName>` plus a named pipe or EventWaitHandle `Local\<AppName>-show`.
  - Electron: `app.requestSingleInstanceLock()` and the `second-instance` event.
  - Python: a lock file or a local socket on 127.0.0.1; the second start sends "show" and exits.
- Administrator rights only if the app really needs them. Then put `requireAdministrator` in the exe's manifest: the
  launcher sees it, starts the app with a UAC prompt, and asks once more (UAC) when the user clicks Stop.
- When the app exits with an error, the launcher shows the last line it printed. Print a clear reason first.

---

## 7. Start, stop, quit

- **Start:** the launcher starts the exe with its install folder as working folder, adds the user's "Launch options"
  as arguments (ignore arguments you do not know instead of failing), and sets these environment variables:

  | Variable | Meaning |
  |---|---|
  | `SIMBAH_STATUS_FILE` | where to write live status (section 13) |
  | `SIMBAH_STOP_FILE` | the stop file for graceful stop (section 13) |
  | `SIMBAH_SESSION_START`, `SIMBAH_SESSION_CONTINUED` | the session id and whether to continue its counters (section 13) |
  | `SIMBAH_ULTRA=1` (plus the `--ultra` argument) | Ultra Start only (section 13) |
  | `SIMBAH_SYNC_DIR`, `SIMBAH_SYNC_SEND`, `SIMBAH_SYNC_RECEIVE` | only when a sync switch is on (section 14) |

- **Stop** (the Stop button, Restart application, and closing the app before an update):
  1. With `"gracefulStop": true`: the launcher creates the stop file and waits.
  2. It asks the app to close, like clicking the window's X (WM_CLOSE / taskkill without /F). Since 1.18.0 it also
     creates the stop file for every app at this step, so an app **without a window** (pythonw, Ultra, a hidden
     console) can close cleanly too: it never gets WM_CLOSE, so it must watch `SIMBAH_STOP_FILE`.
  3. After the stop time it ends the process and its child processes by force, and then any helper processes the app
     started that are still left.

  The stop time is 5 seconds by default, 20 with `gracefulStop`, at least the app's own `"stopSeconds"` (1-300), and
  the user can make it longer per app. Save and close well within it.
- Child processes (helpers, bots, servers, workers) must end when the app ends. Start them hidden, and never let them
  outlive the app.
- Console output (stdout and stderr) goes to `%APPDATA%\Simbah Launcher\logs\<id>.log` ("Open log" on the app's
  page). When it passes 20 MB only the last 1 MB is kept, so keep the real log in the app's data folder.
- Exit code `0` means a normal exit. Any other code is a crash, and "Restart if it crashes" restarts the app then.
  Closing the app's console window (or Ctrl+C in it) is no crash.
- **Quitting the launcher** (since 1.17.6): when the user quits the launcher by hand (tray "Quit", or the X when
  "Close to the tray" is off), the launcher stops **every** app it shows as running, Ultra too, exactly like Stop,
  and forces leftover child processes. So every app must handle a normal Stop well.
  Not stopped: when the launcher updates itself (all apps keep running and are found again by exe name, script and
  shortcut apps by their process id), also when its setup is run by hand, when
  Windows shuts down or logs off (Windows closes them), and when the X only hides the launcher to the tray.
- **Updating an app** closes only that app, and starts it again afterwards in the same mode if it was running
  (Ultra stays Ultra). Other apps are never touched.

---

## 8. Background, tray, autostart

- "Run in the background" starts the app with its window hidden. The app keeps working without a visible window and
  adds a tray icon if the user needs a way in. Optional: support `--background` as a launch option.
- **No own autostart** (Run key, Startup folder, scheduled task). The launcher's "Start when the computer starts"
  does it, so there is one place to turn it on and off. If an older version did this, remove it in the next update.
  Since launcher 1.17.10 it starts the app in Ultra mode (`--ultra`) when the app's last start on that PC was Ultra.
- **No silent self-update in the background.** The launcher does updates. An "Update" button inside the app is fine
  (it may run the same setup with its own window).
- Use as little CPU, GPU, memory, disk and network as possible without making the app slower or worse: no polling
  faster than the data changes, no redraws while hidden, logs written in batches, connections reused.

---

## 9. The setup and silent updates

**Way A (use this): one setup exe that installs, updates and repairs.** Running a newer setup over an older install
updates it and keeps the user's data; the same version again repairs it. If the app is running, the setup closes it
(the launcher also closes it first).

Every install and update started from the launcher happens inside the launcher. The user sees only the launcher's
progress bar. The launcher runs the setup like this:

```
<AppName>Setup.exe /silent /progress "C:\Users\...\Temp\launcher-progress-123.txt"
```

- `/silent`: no window at all (no start screen, no questions, no done screen), use the existing install folder,
  close the running app first, keep the user's data, and **never start the app at the end**. A UAC prompt is fine if
  the setup needs admin rights; nothing else may pop up. Without admin rights (installed per user) is better: an
  automatic update that needs them waits until somebody is at the PC.
- `/progress "<file>"`: append one line per step, a percent, a space and a short text. Skip it when not given.
  Write the first line as soon as the setup runs, before any slow step: with no line 60 s after the setup started,
  the launcher says it has not started (an antivirus sandbox, such as Avast's Autosandbox, can freeze an unsigned
  setup) and offers Stop setup.
  ```
  5 Closing Simbah Example App
  30 Copying files
  70 Creating shortcuts
  90 Registering app
  100 Done
  ```
  C#: `File.AppendAllText(path, $"{percent} {text}\n");`
- Exit code `0` = success (`3010` and `1641` too: done, Windows wants a restart). Any other code is shown as an error,
  with the last `/progress` line (write the reason to a log file in the data folder too). `1223` = the user cancelled UAC.
- The launcher waits for the setup process itself, not for programs it starts. A setup that hands the work to another
  process and exits at once looks finished too early.
- A release zip instead of a setup exe: the exe inside must have `Setup` or `Install` in its name (a zip with only the
  app exe is treated as a portable app, not a setup).
- **Without `/silent` the setup keeps its own window**, for people who double-click it. One setup exe does both.
- A locked exe: check after copying that the installed exe really is the new version. If a file is locked, rename it
  (`<file>.old`, delete later) instead of skipping it silently. A skipped exe next to new files breaks the app.
- NSIS (electron-builder), Inno Setup and MSI setups are detected and get their own silent switch (`/S`,
  `/VERYSILENT /SUPPRESSMSGBOXES /NORESTART /SP-`, `/passive /norestart`). Check that it really shows no window and does
  not start the app.

Test: run `<AppName>Setup.exe /silent /progress "%TEMP%\p.txt"`. No window appears, the app does not start,
`echo %ERRORLEVEL%` shows 0, `%TEMP%\p.txt` ends with `100 Done`, Settings > Apps shows the new version, and the
user's settings are still there.

---

## 10. GitHub releases (how the launcher gets the app)

Every new version is published as a GitHub release in the app's own private repo. This is how the launcher on every
PC finds, installs and updates the app.

**The release:**
- Tag `v<version>`, for example `v1.4.0`: exactly the setup's Product version with a `v` in front.
- Title `<App Name> <version>`.
- One asset: `<AppName>Setup.exe` (or `<AppName>Setup.zip` with only the setup inside). The asset name has no version
  and always contains `Setup`. Do not attach other `.exe`, `.msi` or `.zip` files; if a portable zip must be there
  too, it must not contain `Setup` or `Install` in its name.
- Not a draft and not a pre-release: the launcher reads only `releases/latest`, which skips both.
- Release notes (`body`): what is new, in plain English. The launcher shows them as "What's new" before updating.
- Never attach secrets, settings files or logs.

**What the launcher does with it:**
- Once an hour it lists Simbah's repos (with the GitHub token: also the private ones; archived repos and forks are
  skipped). A repo whose latest release has a setup asset shows up in the library by itself, with **Install**. An app
  already in the library with a matching name is linked to the repo instead. A repo the user removes from the library
  stays away.
- At start, every 15 minutes and on "Check for updates", it reads `releases/latest` of each linked repo. A tag higher
  than the installed `DisplayVersion` shows **Update**, with the release notes.
- It downloads the asset, checks it against GitHub's SHA-256 digest, and runs it with `/silent /progress` (section 9).
- The token is a fine-grained, read-only token (Contents: Read, all of SimonSohlberg's repos), stored encrypted per
  PC in the launcher. A new repo needs no new token. The app itself never needs or sees this token.

**Publishing from the build script** (needs `gh`, signed in once with `gh auth login` on the build PC):

```powershell
# After building $setup (the setup exe) with Product version $version:
$product = (Get-Item $setup).VersionInfo.ProductVersion
if ($product -ne $version) { throw "Setup version $product is not $version" }
if ((gh repo view --json isPrivate -q .isPrivate) -ne "true") { throw "The repo is not private: release skipped" }
$asset = Join-Path $env:TEMP "<AppName>Setup.exe"; Copy-Item $setup $asset -Force   # always the same asset name
$notes = Join-Path $env:TEMP "notes.md"; Set-Content $notes (Get-Content release-notes.txt -Raw) -Encoding utf8
gh release view "v$version" *> $null
if ($LASTEXITCODE) { gh release create "v$version" $asset --title "<App Name> $version" --notes-file $notes }
else { gh release upload "v$version" $asset --clobber }   # same version built again: replace the file
```

`chart-battle-admin/publish_github_release.ps1` is a full example, with a check that stops the push when files or
lines look like secrets. Alternative: a GitHub Actions workflow that builds on `windows-latest` and runs
`gh release create` when the version is new (the launcher's own `.github/workflows/release.yml` does this).

**Local test without a release:** copy the setup to the Desktop or Downloads
(`Copy-Item $setup ([Environment]::GetFolderPath("Desktop")) -Force`). The launcher sees a newer setup there within
a few seconds and shows Update too.

---

## 11. How everything talks to each other

There is no network link between the launcher and the apps. Everything goes through GitHub, Windows and small files:

| From → to | How |
|---|---|
| App → launcher: "this is installed, this version" | Registry Uninstall key (section 5) |
| App → launcher: "a new version exists" | GitHub release `v<version>` with `<AppName>Setup.exe` (section 10) |
| Launcher → app: install or update | Runs the setup with `/silent /progress "<file>"` (section 9) |
| App → launcher: "what I support" | `simbah-launcher.json` in the install folder (section 13) |
| Launcher → app: mode and session | Arguments (`--ultra`, launch options) and `SIMBAH_*` environment variables (section 7) |
| App → launcher: "what I am doing" | Status file, every 30 s (section 13) |
| Launcher → app: "stop now" | Stop file, then WM_CLOSE, then force (sections 7 and 13) |
| PC → PC (app settings) | OneDrive folder from `SIMBAH_SYNC_DIR` (section 14) |
| PC → PC (the library) | The launcher syncs its own library through OneDrive; it finds the app by its fixed names |
| App's developer ↔ launcher's developer and the other apps | `SIMBAH-NOTES.md` in each repo (section 12) |

---

## 12. SIMBAH-NOTES.md (notes between the apps)

Every Simbah repo (`simbah-launcher`, `simbah-trader`, `kebnekaise-trader`, `simbah-pc-optimizer`,
`chart-battle-admin`, `simbah-builder`, and the new app) has `SIMBAH-NOTES.md` in its root. It is how the apps,
the launcher and whoever works on them tell each other what changed and what they need.

- **Before starting work:** read `SIMBAH-NOTES.md` in the other repos for new ideas and requests aimed at this app.
- **After every update or release:** add an entry at the **top** of this repo's file. Never put secrets in it.

Start the file like this:

```markdown
# SIMBAH-NOTES

Newest first. One entry per update or release: date, version, what changed, ideas, and what the other apps or
Simbah Launcher need to do. Never put secrets here.
```

Each entry:

```markdown
## 2026-12-12 · 1.0.0 (first release)

Why: what Simbah asked for, or what was wrong.

What changed:
- ...

Ideas:
- ...

Other apps / launcher:
- What the launcher or another app needs to do, or "nothing to do".
```

Requests to the launcher go under "Other apps / launcher", for example: "Launcher: add `KNOWN_REPOS` entry
`simbahexampleapp` → `SimonSohlberg/example-repo`", or "Launcher: this app needs 40 s to stop (stopSeconds is set)".

---

## 13. simbah-launcher.json (Ultra Start, live status, Restart, graceful stop)

Optional, mainly for apps that do work in the background. The setup puts this file next to the app exe:

```json
{ "ultraStart": true, "status": true, "restart": true, "gracefulStop": true, "stopSeconds": 20 }
```

Each key is optional; leave out what the app does not support. The launcher shows the Ultra Start button, the Status
line and the Restart button only for what is `true` here. Ship a key only when that feature works.

**Ultra Start** (`"ultraStart": true`): the launcher starts the app with `--ultra` and `SIMBAH_ULTRA=1`, hidden, at
below-normal priority, so Simbah can play games meanwhile.
- C#: `bool ultra = args.Contains("--ultra") || Environment.GetEnvironmentVariable("SIMBAH_ULTRA") == "1";`
- Python: `ultra = "--ultra" in sys.argv or os.environ.get("SIMBAH_ULTRA") == "1"`
- In Ultra mode the app runs only its real work, exactly as normal (same settings and results), with no main window,
  splash, animations, charts, video, sound or GPU rendering, and **never a console or cmd window** (helpers hidden:
  .NET `CreateNoWindow = true`, Python `pythonw` or `CREATE_NO_WINDOW`, Node `windowsHide: true`). A tray icon with
  "Open window" and "Quit" is fine. Keep the work light: cap worker counts so the PC gets lighter, not heavier.
- **Open app while in Ultra:** the launcher starts the exe again without `--ultra`. The running copy only shows its
  window (single instance, section 6). The work never stops, pauses or restarts. Closing the window goes back to Ultra.

**Live status** (`"status": true`): write this to the path in `SIMBAH_STATUS_FILE`
(started outside the launcher: `%APPDATA%\Simbah Launcher\status\<App Name>.json`):

```json
{ "state": "ok", "text": "Scanning 12 markets, 2 signals today", "updated": "2026-12-12T20:15:00Z" }
```

- `state`: `ok` (green), `warning` (yellow) or `error` (red). `text`: one short English line, at most 200 characters,
  about what the app does now. `updated`: UTC ISO 8601.
- Write at start, on every change (at most every 2 s) and at least every 30 s. After 90 s without an update the
  launcher shows "No sign of life". Write atomically (`.tmp`, then rename). Create the folder if missing. Never
  write secrets, account numbers, amounts of money in an account, or personal data.

**Restart application** (`"restart": true`): the launcher stops the app the normal way and starts it again in the
same mode. The app saves its state, finishes or safely pauses open work, frees locks and ports, and on the next start
picks up where it was, with no doubled work.

**Session counters:** the launcher sets `SIMBAH_SESSION_START` (milliseconds since 1970, UTC: the session id) and
`SIMBAH_SESSION_CONTINUED` (`1` after Restart, an update or a crash restart; `0` for a new session). Save the session
counters with the `SIMBAH_SESSION_START` they belong to, in the data folder (never the install folder). When
`SIMBAH_SESSION_CONTINUED` is `1` and the saved start is the same, continue the counters; otherwise start at 0.

**Graceful stop** (`"gracefulStop": true`): Stop, Restart, an update and quitting the launcher first create the file
in `SIMBAH_STOP_FILE` (not set: `%APPDATA%\Simbah Launcher\control\<App Name>.stop`). Check for it every second. When
it appears: do what the app's own Disconnect/Stop button does, save settings and counters, write the status one last
time ("Stopped"), and exit the process. Do not delete the stop file; the launcher removes it. Do the same on a normal
close (WM_CLOSE, Ctrl+C).

**stopSeconds** (1-300): how long the app needs to close safely. Stop, Restart, updates and quitting the launcher wait
at least this long before forcing it. Without it: 5 s, or 20 s with `gracefulStop`.

---

## 14. Settings between PCs (only when the user turns it on)

Each app has two switches in the launcher, per PC and never synced: "Sync settings" (this PC sends) and "Receive
settings" (this PC applies). Both are off by default. The app's local settings file stays the main copy.

Where to find the switches, in this order:
1. Environment variables, set when the launcher starts the app and a switch is on: `SIMBAH_SYNC_DIR` (the OneDrive
   folder, `...\OneDrive\Simbah Launcher\appdata\<App Name>`), `SIMBAH_SYNC_SEND` and `SIMBAH_SYNC_RECEIVE` (`1`/`0`).
2. Else `%APPDATA%\Simbah Launcher\sync-folders.json`, the entry under the app's fixed name:
   `{ "<App Name>": { "dir": "...", "send": true, "receive": false } }`. This covers starts outside the launcher.
3. No entry: both off. Then never read or write the synced folder.

```python
def get_sync():
    d = os.environ.get("SIMBAH_SYNC_DIR")
    if d:
        return d, os.environ.get("SIMBAH_SYNC_SEND") == "1", os.environ.get("SIMBAH_SYNC_RECEIVE") == "1"
    try:
        with open(os.path.join(os.environ["APPDATA"], "Simbah Launcher", "sync-folders.json"), encoding="utf-8") as f:
            e = json.load(f).get(APP_NAME) or {}
        return e.get("dir"), bool(e.get("send")), bool(e.get("receive"))
    except (OSError, ValueError, KeyError):
        return None, False, False
```

- **Send on:** every time the user changes a setting (and once at start if the file is missing), write the portable
  settings to `<dir>\settings.json`, with a `saved` time (UTC) and the app version.
- **Receive on:** at start and when that file changes, apply it if it is newer than the last one applied. Do not send
  back a change you just received.
- Portable means what the user chose: preferences, layouts, lists, presets. **Never** send PC-specific data (paths,
  window position, hardware, backups of the PC's original values), caches, logs, running state, or passwords, keys,
  tokens and sign-ins.
- Write atomically (`.tmp`, then rename). If the file cannot be read (OneDrive still syncing), keep the current
  settings and try later; never reset to defaults. Missing keys mean "keep the local value".

---

## 15. Secrets

- Never commit tokens, API keys, passwords, private keys, `.env` files or real settings files. Put them in
  `.gitignore`; ship `config.example.json` with empty values instead.
- Never put secrets in release assets, release notes, `SIMBAH-NOTES.md`, the status file, logs, or the synced
  settings.
- Keep them on the PC: in `%APPDATA%\<App Name>` (encrypted with DPAPI where possible) or Windows Credential Manager.
- Before every push, check the staged files and added lines for keys (see `chart-battle-admin/publish_github_release.ps1`).
- If a secret was pushed: revoke it at once and make a new one. Deleting the commit is not enough.

---

## 16. Before you ship

1. The version is raised, and the setup's Product version, the tag and `DisplayVersion` are the same number.
2. `<AppName>Setup.exe /silent /progress "%TEMP%\p.txt"`: no window, the app does not start, exit code 0, `100 Done`.
3. Install over the previous version: settings are still there, no second copy, Settings > Apps shows the new version.
4. The GitHub release `v<version>` exists, is "Latest" (not draft, not pre-release) and has `<AppName>Setup.exe`.
5. In Simbah Launcher, "Check for updates": the app shows **Update** with the release notes; the update installs with
   the launcher's progress bar; Launch and Stop work; Stop ends the app and its child processes within the stop time.
6. With `simbah-launcher.json`: Ultra Start shows no window and no console, Open app while in Ultra keeps the work
   running, the Status line is green, Restart keeps the session counters, quitting the launcher stops the app cleanly.
7. An entry is at the top of `SIMBAH-NOTES.md`, and no secrets are in the repo or the release.

---

## 17. Apps without an installer (way B, only if a setup exe is impossible)

An update package is a zip named `<App>-<version>.dtupdate` (`.zip` and `.update` work too) with a `manifest.json`:

```json
{
  "app": "SimbahExampleApp",
  "version": "1.4.0",
  "notes": "What is new.",
  "files": { "app.py": { "sha256": "<lowercase hex sha256 of the file>" } }
}
```

- `app` never changes. `files` lists every file to install, relative to the install folder, with forward slashes and
  no `..`. Only listed files are written, so user data next to the app is left alone (keep it in `%APPDATA%` anyway).
- Optional `versionFile`: a file in the install folder that always holds the installed version.
- The launcher checks every checksum, closes the app, writes the files with a backup, and rolls back if anything fails.
- Build the zip with `[IO.Compression.ZipFile]`, not `Compress-Archive` (it drops folders from the paths).
- Publish it through an online `update.json` (the app's "Online update feed" setting), or put it on the Desktop.
  Full format: `docs/UPDATE_FORMAT.md` in `simbah-launcher`.
