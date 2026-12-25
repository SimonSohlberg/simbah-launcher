# SIMBAH-NOTES

Newest first. One entry per update or release: date, version, what changed, ideas, and what the other apps need to do.
Never put secrets here.

## 2026-12-25 · 1.20.2 (checked on a real laptop: the launcher's own update is fast and visible)

Why: Simbah lent the laptop (24 Dec) to look at the launcher on a real PC, with 150% scaling and an antivirus. 1.18.3 updated
itself to 1.20.1 there and kept the library, but the launcher was gone for almost a minute with nothing on the screen.

What changed:
- The launcher's own update is much faster, and a window shows how far it is until the new version opens. In the tray or
  minimized nothing is shown.
- After its update the launcher comes back as it was: open (also with "Start in the tray" on), minimized or in the tray.
- An app the launcher started shows as "Running" or "Running (Ultra)" also after the launcher updated itself, and when it
  runs as administrator (it said "started outside the launcher"). An app that really was started outside it also gets its
  "Last played" time.
- An automatic update that needs administrator rights (Simbah X Donut Smp, PC Optimizer) waits until you are at the PC.
  With nobody there Windows gave up its question after 2 minutes: the app was closed for nothing, and the update failed
  with "The installer was cancelled". The message now says what happened, too.
- "Clean up old versions" also finds the setups the launcher kept for apps that are no longer in the library (often more
  than 100 MB each). It no longer offers its own copy of the newest setup, which came back every time.
- A page opened from another one starts at its top ("Move my library..." in Settings opened scrolled down).
- Full screen uses the whole top bar. While a dialog is open, the window buttons are as dark as the rest.
- The app list works with screen readers. Smaller things: nothing moves in the top bar while it checks for updates, nor in
  "Add an installed program" while you search.

Tests: the setup's window and an update in the tray (self-update.js, on Windows), the state after an update, full screen,
clean up and the dialogs (features.js), an automatic update that needs administrator rights (robust.js).

Waits for Simbah:
- A code-signing certificate (costs money), so Avast and SmartScreen stop holding new setups.
- Avast on the home PC: exceptions for `%APPDATA%\Simbah Launcher\` and `%LOCALAPPDATA%\Programs\Simbah Launcher\`.

Other apps:
- Simbah Trader (simbah-trader) and PC Optimizer, an idea: their setups ask for administrator rights (`requireAdministrator`
  in `src/Setup/app.manifest`), so an automatic update cannot run while Simbah sleeps. Simbah Trader installed per user
  (`%LOCALAPPDATA%\Programs`, as Kebnekaise Trader and Chart Battle Admin do) would update by itself at night.

## 2026-12-24 · 1.20.1 (autostart and crash restart per PC)

Why: Simbah said yes (24 Dec) to the open question of 1.20.0. A bot turned on for one PC also started on the other one, with
the same account.

What changed:
- "Start when the computer starts" and "Restart if it crashes" belong to each PC. They no longer follow the library to your
  other PCs (OneDrive or a .json file). Every PC keeps what it has now, so turn them off where an app should not start.
  A new PC begins with both off.

Tests: two PCs and an older launcher that still shares the switches (test/core.test.js), the .json file (features.js).

Waits for Simbah:
- A code-signing certificate (costs money), so Avast and SmartScreen stop holding new setups.
- Avast on the home PC: exceptions for `%APPDATA%\Simbah Launcher\` and `%LOCALAPPDATA%\Programs\Simbah Launcher\`.

Other apps / launcher: nothing to do.

## 2026-12-24 · 1.20.0 (finished version: every function reviewed, safer updates, crash restart that always works)

Why: Simbah asked (23 Dec, night) for the finished version: review every function, also the small ones, fix, improve, test.

What changed:
- The launcher stays open until its own setup really works. A setup that an antivirus holds back used to close the
  launcher for good; now it says so after 2 minutes, with "Try again".
- A full disk or a locked file during the launcher's setup brings the old version back instead of no launcher at all.
- "Restart if it crashes" also works after a launcher update, and closing an app's console window is no longer a crash.
- Two PCs that change the library at the same time keep both changes. The same app is never listed twice.
- Right-click an app for its menu. Arrow keys, Enter and Esc work in the list and the search. Files can be dropped several at a time.
- "Update all" asks once for all running apps, before the download, and then updates them one after another.
- Clear messages at the top when the library cannot be saved or a launcher update does not start. New: Settings > Open the
  launcher's log (starts, stops, installs, errors; never a token).
- Uses less: programs are looked up every 4 s only while the window is used (10 to 30 s else), GitHub is asked for all apps at
  once, a launcher setup is downloaded once, and the setup is 8 MB smaller.
- An update asked for while the app closes, or while another setup runs, waits and is never lost.
- Apps started as administrator: a declined prompt and a program that cannot start are told apart. MSI setups can ask for admin rights.
- Python apps on a PC where "python" only opens the Microsoft Store use the Python that is really installed.
- Text you typed is saved when the window goes to the tray or closes. A crashed window opens again by itself.
- A desktop icon you deleted does not come back with every launcher update.
- Electron 45.8.2 (security fixes).

Tests: test/smoke/robust.js (crashes, full disk, two PCs at once, a held setup) and self-update.js (the real setup on
Windows: self-update with a running app, crash restart after it, a full disk). Pull requests run them. The release text
now comes from this list (scripts/release-notes.js).

Waits for Simbah:
- "Start when the computer starts" and "Restart if it crashes" are synced to every PC. Should they be per PC?
- A code-signing certificate (costs money), so Avast and SmartScreen stop holding new setups.
- Avast on the home PC: exceptions for `%APPDATA%\Simbah Launcher\` and `%LOCALAPPDATA%\Programs\Simbah Launcher\`.

Other apps / launcher: nothing to do. The rules for apps are the same (docs/apps/New-app-template.md: Ctrl+C or closing the
console window is not counted as a crash).

## 2026-12-23 · 1.19.0 (full screen, easy GitHub token, library as a .json file)

Why: Simbah asked (23 Dec) to make the launcher ready for release: full screen and windowed, every function working, keys
easy to enter, and instructions for how a .json file is copied, put into the app and shared between devices.

What changed:
- Full screen and window: F11, a button in the top bar or Settings; Esc leaves full screen. Kept per PC. The window also
  opens with the size and place it had (before: 1180x740 again after every 2 minutes in the tray).
- GitHub token in three steps: "Create a token on GitHub" opens the page filled in, "Paste and save" takes it from the
  clipboard, tests it and says how many private repos it opens (a token for "Public repositories" only looked fine before
  and gave no updates). A bar at the top says when the token is missing or expired; before, updates just stopped.
- Library file (.json): export and import with every step explained in the app (? > step 3, + Add, or Settings). Optional:
  the GitHub token in the file, locked with a password. Import adds and updates, never removes. Dropping a .json works too;
  before, a .json picked under + Add became a "program".
- Uninstall: an uninstaller that takes over 2 minutes says so and gets a Stop button (asked for by Simbah PC Optimizer
  1.11.1). It used to block every update and the launcher's own update for ever.
- Windows: .ps1 apps never started (PowerShell without a console ends at once). They start now, also from a shortcut.
- Windows: "Run in the background" for a .bat, .cmd or .ps1 opened a window for each program the file started. Now there
  is no window, and what those programs print is in the app's log.
- Dark scroll bars and a dark token field (they were white).
- Tests: test/smoke/features.js, and pull requests now click through the launcher on Windows and install the real setup.

Ideas:
- Code-sign the setup (Avast, SmartScreen): still the one thing that makes new versions install without questions.

Other apps / launcher: nothing to do. Keys that belong to an app stay in that app; the launcher never asks for them.

## 2026-12-16 · 1.18.3 (held setup: no fake percent, UAC wait told apart)

Why: a second look at the same Avast case as 1.18.2 (Simbah, 16 Dec: the Simbah PC Optimizer update hung at 97%).
1.18.2 counted the 60 s from the click, so a slow answer to the UAC prompt (or a night update waiting for it) also
looked like an antivirus, and the bar still climbed toward 97%.

What changed:
- Windows: the launcher knows when the setup process exists (startAndWait prints "started"). Before that it shows
  "Waiting for your OK (Windows admin question, see the taskbar)..." instead of a rising percent. The 60 s, the
  estimate and the saved install time count from the real start.
- A setup with no progress line 60 s after it started shows "Not started after 60 s: an antivirus may be holding it.
  Click Stop setup." with an empty bar (no percent). Stop setup asks with text for that case, and stopping it says to
  allow it in the antivirus and install again (not "click Repair"). A setup stuck for 10 minutes keeps the 1.18.2 text.
- The download is removed after a failed install without an error when a frozen setup still locks it.
- Smoke test: the fake setup writes no progress and runs past LAUNCHER_HELD_SECS=2; the check sees the message and the
  Stop setup offer. docs/apps/New-app-template.md and docs/LAUNCHER_RULES.md: write the first progress line at once.

Ideas:
- Stop setup cannot end an elevated setup from the non-admin launcher; it frees the launcher, and a restart ends the
  frozen process. An elevated kill (one UAC prompt) could be added if this comes back.

Other apps / launcher: same as 1.18.2 (first progress line at once; Avast exceptions on PCs with Avast).

## 2026-12-16 · 1.18.2 (a setup held by an antivirus no longer sits at 97%)

Why: Simbah reported (16 Dec) that the Simbah PC Optimizer 1.11.0 update hung at 97%. A read-only check on the home PC
showed Avast's Auto-Sandbox held the new, unsigned SimbahPCOptimizerSetup.exe before it ran a single line (autosandbox.log:
"Result: Sandboxing"; the setup process had 1 thread, 0 handles, 0 CPU time, and no progress file was ever made).
The 97% was only the launcher's time estimate. Avast also sandboxed Simbah Launcher.exe a few times. Nothing was installed
halfway: 1.10.1 stayed in place. Avast came onto that PC on 13 Dec, so 1.11.0 was the first update to meet it.

What changed:
- A setup that was asked for progress lines (/progress {progressFile}) and wrote none for 60 s now says
  "No sign of the setup yet (1 min). An antivirus may be holding it." and offers "Stop setup" at once, instead of
  a bar that climbs to 97% and only offers Stop after 10 minutes. When the setup starts writing lines, the hint and the
  button go away.
- The "Stop setup" question explains the antivirus case: allow the setup file there and try again.

Ideas:
- Code-sign the launcher and the app setups: Avast and SmartScreen sandbox or block unsigned, rarely seen files far less.
- Report the setups to Avast as false positives after each release.

Other apps / launcher:
- On a PC with Avast, add exceptions for `%APPDATA%\Simbah Launcher\downloads`, `%APPDATA%\Simbah Launcher\setups` and
  `%LOCALAPPDATA%\Programs\Simbah Launcher` (Avast: Menu > Settings > General > Exceptions), or every new unsigned setup
  may be held again.
- Setups should write their first progress line as early as they can, so the launcher knows they really started.

## 2026-12-16 · 1.18.1 (every app repo checked)

Why: Simbah asked (16 Dec) to release the newest version and to check that every app repo shows up in the launcher,
the new Simbah Sonar Sound included.

What changed:
- Checked: with the GitHub token set, the launcher lists all 7 app repos (Simbah X Donut Smp, Kebnekaise Trader,
  Simbah PC Optimizer, Chart Battle Admin, Simbah Hex Search, Simbah Sonar Sound, Simbah Macro Studio). Simbah Builder
  stays retired (RETIRED_REPOS). The school PC's library already had all 7.
- An app still called "Simbah Trader" that the GitHub scan links to its repo gets its new name (Simbah X Donut Smp)
  at once, not only after the next launcher start.
- Simbah Macro Studio added to KNOWN_REPOS, like Hex Search and Sonar Sound.

Other apps / launcher:
- Every app repo is private: a PC finds new apps and their updates only with the GitHub token in Settings (stored per
  PC, never synced).

## 2026-12-16 · 1.18.0 (night audit: safer stops, updates and sync)

Why: Simbah asked for an all-night audit of the launcher (16 Dec): find and fix bugs, crashes, edge cases and
lag, finish half-done features, add useful ones, test everything. Two rounds of reviewers (network, processes,
installs, data/sync, UI, performance, security) plus a review of the whole change; about 100 problems fixed.

What changed (most important first):
- Quit can no longer close unrelated programs: the process-tree walk only follows children younger than their parent
  (Windows reuses process ids, so explorer.exe could look like a child of an app).
- Stopping an app started as python.exe/pythonw.exe/cmd.exe + a script no longer closes every Python or console
  program on the PC: such apps are followed and stopped by their own process id.
- Script and shortcut apps (Kebnekaise Trader through its .lnk) are found again after a launcher update by their
  process id, so they keep showing as running (Ultra too), Stop works and Quit closes them.
- Every Stop now also writes the stop file (SIMBAH_STOP_FILE), admin apps too, so an app without a window (pythonw, Ultra) can close
  cleanly instead of being forced. Helpers an app leaves behind are closed after every Stop, not only at Quit.
- A failed or cancelled update starts the app it closed again (a bot no longer stays off after a failed night
  update). An automatic install tries each version once. A setup is waited for alone (one that opens the app at its
  end no longer hangs). Exit codes 3010/1641 count as success. Declined UAC is shown as such. Quit during a
  download pauses it (it goes on next time) instead of starting its setup; a failed automatic download is tried
  again at the next check; a cut-off Repair finishes at the next start.
- Running the launcher's setup by hand no longer closes the apps (flag file), and a leftover busy.lock no longer makes
  it wait 15 minutes. An update while in the tray starts the new launcher in the tray.
- Library sync: objects merged in place (play time and install results no longer lost), the same file whatever the
  app order (no endless rewriting between PCs), per-PC values never cause a write, writes retried and flushed on quit,
  a read error is no longer taken for "first PC". The same GitHub repo added on two PCs becomes one app (play time and switches kept). Removed
  GitHub apps are merged between PCs, and Settings > GitHub has "Show them again".
- Downloads: 60 s stall watchdog, disk-full and clear network messages, ETag cache for GitHub (fewer requests),
  rate limit and token errors told apart, an expired token no longer blocks the launcher's own update, a failed
  online check keeps the known update and Install buttons, feeds that are not JSON get a clear error.
- Security: files a browser saved (Mark of the Web) are never installed by themselves, only after a question. .bat
  apps start with correct quoting. The release job publishes only from main and keeps no write token on disk.
- Library file: written atomically with fsync, a backup (library.json.bak) is used if it is ever damaged, and an
  unchanged library is not rewritten. App logs are capped at 20 MB (last 1 MB kept).
- New: "Open log" on the app's page, "Stop setup" for a setup stuck over 10 minutes, keyboard use (Esc, Ctrl+F or /,
  F5, Tab through the list and toggles, focus stays in dialogs), and the window fits at its smallest size.
- Lighter: the hidden window started with Windows is freed after 2 minutes (about 100 MB), the installed-programs read
  costs far less CPU, Stop checks once a second instead of 4 times, fewer file checks per update check, downloaded
  setups are moved instead of copied, only the start of a zipped setup is unpacked to read its version.
- Tests: 22 unit tests and a new end-to-end test (test/smoke/run.js, 18 checks) that starts the real launcher with
  a fake GitHub and a fake app.

Ideas:
- "Restart if it crashes" works only for apps the current launcher started; for admin apps and apps found again
  after a launcher update it would need a small watcher process per app.
- Package installs (.dtupdate) still hold the whole package in memory while they install.

Other apps / launcher:
- Every app: an app without a window (Ultra, pythonw) should watch SIMBAH_STOP_FILE and close cleanly when it appears;
  the launcher now writes it on every Stop. Recommended: a QuietUninstallString in the uninstall registry key.
  docs/apps/New-app-template.md (and the project copy) has the details.
- Kebnekaise Trader (other bot): Stop in Ultra reaches the app only through the stop file. See ULTRA_START.txt 6b.
- Setups: a release zip must have Setup or Install in the name of the exe inside.

## 2026-12-16 · 1.17.11 (lighter window, Simbah Sonar Sound)

Why: Simbah said on 16 Dec that the launcher feels slow and laggy, and asked for the surround-sound app (Simbah Sonar
Sound) in the launcher.

What changed:
- The window no longer gets every app's icon (about 100 KB each, and it also got the library copy `iconData`) on
  every state. Icons come only when they change; the window keeps the ones it has. Before, every state (every 4 s
  while an app with live status runs, and after every save) carried all icons twice.
- The window redraws only when something it shows changed. Before, the list, the app page and Downloads were rebuilt
  every 4 s, so a button could be replaced under the mouse and a click got lost.
- Saves in a row are written once, 100 ms later (the library file holds the icons, so each write is large). The
  library is written at once when the launcher quits, updates itself or Windows shuts down.
- One file check per app per state instead of three (slow on network/cloud drives).
- The moving progress bar uses transform (GPU), not layout on every frame.
- "Check for updates" (the button) also looks for new apps on GitHub at once, not within the hour.
- `KNOWN_REPOS`: Simbah Sonar Sound -> `SimonSohlberg/simbah-sonar-sound`.

Simbah Sonar Sound:
- The repo is private and has no release yet (16 Dec, first release in progress on its `claude/first-release`
  branch). The launcher lists it by itself once the latest release has `SimbahSonarSoundSetup.exe` (any
  `*Setup*.exe/msi/zip`). A private repo needs the GitHub token in the launcher's Settings on each PC.

Ideas:
- If the launcher still lags while an app updates: draw progress in place instead of a redraw 5 times a second.

Other apps / launcher:
- simbah-sonar-sound: nothing more needed. Keep the setup name `SimbahSonarSoundSetup.exe` and the release from
  GitHub Actions.

## 2026-12-14 · 1.17.10 (Ultra Start for Kebnekaise Trader)

Why: Simbah said on 14 Dec that Ultra mode does not work for Kebnekaise Trader. On DESKTOP-HK9D2J3 the app's side
is fine: `simbah-launcher.json` is there, `--ultra` reached the app and its log says "Started in Ultra mode" (8-9
Dec). After 9 Dec 04:23 (the PC shut down) Ultra never started again. Two launcher gaps explain that:

What changed:
- renderer.js: ULTRA START is shown also while an app update waits. Before, an available update hid the button and
  only "Launch without updating" (normal mode, with the window) was left. Kebnekaise Trader releases often (12
  releases on 11 Dec), so the button was often missing.
- main.js: new per-PC `lastUltra` (never synced). Every start records whether it was Ultra, and "Start when the
  computer starts" starts the app the same way. Before, a PC restart always brought the app back in normal mode.

Ideas:
- Ultra only hides the window and lowers the priority. If the PC still lags, the app's own work (scan, backtest,
  training at once) is the load, not the launcher.

Other apps / launcher:
- Kebnekaise Trader: nothing required. Optional: add `"gracefulStop": true` to `simbah-launcher.json` once the app
  handles `SIMBAH_STOP_FILE` (rules 6b), so the launcher's Stop does the app's own safe Quit without a close message.

## 2026-12-14 · 1.17.9 (Simbah Trader shown as "Simbah X Donut Smp")

Why: Simbah renamed Simbah Trader to "Simbah X Donut Smp" on 14 Dec (app 0.21.364).

What changed:
- `simbahxdonutsmp` joins the Simbah Trader alias group in lib/core.js, so setup/package names, Stop wait (20 s)
  and old-version clean-up treat the new name as the same app.
- New `REPO_NAMES` + `renameApps()` in main.js: at start and after reading the synced library, a library app linked to
  `SimonSohlberg/simbah-trader` that still has an old name (Simbah Trader, Donut Trader, Apex Trader) is renamed to
  "Simbah X Donut Smp". A name the user chose themselves is left alone. The GitHub scan also uses the new name.

Other apps / launcher:
- simbah-trader: repo name, `SimbahTraderSetup.exe`, install folder, registry key and %APPDATA%\Simbah Trader stay the
  same, so updates and user data keep working. Only the shown name changed.

## 2026-12-14 · 1.17.8 (Simbah Builder removed from the launcher)

Why: Simbah asked on 14 Dec to take Simbah Builder out of the launcher.

What changed:
- `simbahbuilder` is gone from `KNOWN_REPOS` in main.js (added in 1.17.4).
- New `RETIRED_REPOS` in main.js (`SimonSohlberg/simbah-builder`): the hourly GitHub profile scan never adds it again,
  even though its releases still have `SimbahBuilderSetup.exe`.
- At start, and after reading the synced library, an app linked to that repo or named "Simbah Builder" is removed from
  the library (and marked deleted, so the other PC drops it too). Like "Remove", the program itself stays installed;
  uninstall it from Windows Settings > Apps if it is no longer wanted.

Other apps / launcher:
- simbah-builder: nothing changed in its repo. It is no longer offered or updated by the launcher.
- To bring an app back later, take its repo out of `RETIRED_REPOS`.

## 2026-12-12 · 1.17.7 (Simbah Hex Search)

Why: Simbah asked on 12 Dec to add the new app, Simbah Hex Search, to the launcher.

What changed:
- An app named "Simbah Hex Search" is linked to `SimonSohlberg/simbah-hex-search` (`KNOWN_REPOS` in main.js), like
  Simbah Builder in 1.17.4. The GitHub profile scan (with a token, the repo is private) also adds it to the library
  with Install once its first release `v1.0.0` with `SimbahHexSearchSetup.exe` is out.

Ideas:
- Simbah Hex Search could later get a `simbah-launcher.json` if it gains background work (Ultra, status).

Other apps / launcher:
- Simbah Hex Search: publish release `v1.0.0` (merge its first-version PR, its workflow does the rest). Until then the
  launcher has nothing to install. The repo name already turns into the app name, nothing else to do.

## 2026-12-12 · no new version (1.17.6 is still the latest), new-app guide

Why: Simbah asked on 12 Dec for one set of instructions with everything a new app needs to fit into the launcher,
and how the apps and the launcher work together through GitHub.

What changed (docs only, no launcher code):
- `docs/apps/New-app-template.md` is now a complete, self-contained guide for a new app: one fixed name everywhere,
  the private repo and its files, version, install and registry, the program file, start/stop/quit (incl. 1.17.6:
  quitting the launcher stops every app), the setup with `/silent /progress`, GitHub releases (tag `v<version>`,
  asset `<AppName>Setup.exe`, not draft or pre-release, auto-discovery once an hour), how everything talks to each
  other, SIMBAH-NOTES.md, simbah-launcher.json (Ultra, status, restart, graceful stop, stopSeconds), settings between
  PCs, secrets, and a test list. Paste it into a new app's Claude project.
- `docs/LAUNCHER_RULES.md` points to it, and GitHub releases are no longer called optional.

Ideas:
- A tiny example repo (setup exe + publish script) that a new app can copy would make starting even faster.

Other apps / launcher:
- New apps: follow docs/apps/New-app-template.md. Existing apps: nothing to do.
- If a new app's repo name does not turn into its app name (e.g. `simbah-example-app` -> "Simbah Example App"),
  the launcher needs a `KNOWN_REPOS` entry in main.js; the app asks for it in its SIMBAH-NOTES.md.

## 2026-12-11 · 1.17.6 (quitting the launcher closes every app)

Why: Simbah asked on 11 Dec that all apps stop when the launcher is closed by hand, but not for updates, so nothing
is left stuck running in the background.

What changed:
- Tray "Quit", or the X when "Close to the tray" is off, now stops every app the launcher shows as running (Ultra
  too, and apps it found running by their exe), the same way Stop does: graceful stop file, close, then forced after
  the app's stop time. The launcher hides and stays in the tray ("closing your apps...") until they are gone.
- Helpers an app started (for example signalbot's python workers) are listed with their start time before the stop
  and forced afterwards if they are still alive, so they cannot outlive their app as orphans.
- A launcher update (Update launcher, automatic or not) still leaves all apps running, and app updates still close
  and restart only the app being updated. Windows shutdown/log off is left to Windows.
- The X with "Close to the tray" on still only hides the launcher; apps keep running.

Other apps / launcher:
- Apps that do not want to be cut off at quit should support the graceful stop file (SIMBAH_STOP_FILE) and, if they
  need longer than 20 s, set "stopSeconds" in simbah-launcher.json. Docs: docs/ULTRA_START.txt.

## 2026-12-11 · 1.17.5 (setup can no longer leave a broken launcher)

Why: Simbah said on 11 Dec that the launcher does not start on one of the PCs and that the PC is slow.

What was wrong (checked on the PC):
- The update of 10 Dec replaced every launcher file except `Simbah Launcher.exe`, which was locked at that moment.
  NSIS skips a file it cannot write without a word in a silent install, so the old 1.15.2 exe sat next to the
  1.17 Electron files and crashed at every start ("Fatal error: Version mismatch between V8 binary and snapshot").
  Not a weak PC. Running the setup once by hand repairs it; library and settings in %APPDATA% are kept.
- The slow PC was Kebnekaise Trader, not the launcher: signalbot in Ultra ran backtest (11 workers), train run
  (11 workers) and scan (8 workers) at the same time, about 40 pythonw processes, on an i5-1335U with 12 threads
  and 7.6 GB RAM (0.46 GB free).

What changed:
- The setup waits up to 20 s for the exe to be free (closing the launcher again in between). If it is still locked,
  it renames it to `Simbah Launcher.exe.old` (a running exe can be renamed, not overwritten) and deletes that later.
- After copying, the setup checks that the installed exe has the file version of the exe in the setup. If not, it
  stops with a message ("restart the PC and run this setup again") and exit code 2, instead of starting a launcher
  that crashes.

Other apps / launcher:
- Kebnekaise Trader / signalbot: do not run backtest, train and scan at once in Ultra on a PC with 12 threads, or
  cap the workers (for example cores / 2 for everything together). Ultra should make the PC lighter, not heavier.
- Other app setups (Simbah Trader, PC Optimizer, Builder): same risk if they overwrite a running exe silently.
  Check that the exe was replaced, or rename a locked one first.

## 2026-12-11 · 1.17.4 (Simbah Builder)

Why: Simbah asked on 11 Dec to add `SimonSohlberg/simbah-builder` to the launcher.

What changed:
- Simbah Builder is a known app: `KNOWN_REPOS` links an app named "Simbah Builder" to `SimonSohlberg/simbah-builder`,
  so updates come from its GitHub releases even if it was added by hand or found on the PC.
- It already shows up by itself in the library with Install (the GitHub profile scan finds release v0.1.0 with
  `SimbahBuilderSetup.exe`). Its setup follows the launcher rules (`/silent /progress`, registry key
  "Simbah Builder", `C:\Program Files\Simbah Builder\SimbahBuilder.exe`), so install, launch and update work like
  Simbah Trader. The GitHub token must reach the repo: "All repositories", or add simbah-builder to the token.

Other apps / launcher:
- Simbah Builder: optional `simbah-launcher.json` in the setup for Ultra Start, status, Restart and `"stopSeconds"`
  (docs/ULTRA_START.txt). Until then Stop waits 5 s and then closes the window; the bot leaves the server when the
  window's pipe closes. The launcher cannot install Node.js LTS, which the bot needs: the window says so if missing.

## 2026-12-10 · 1.17.3 (review round 5)

What changed:
- An Ultra start of an app that turns out to need administrator rights stays Ultra (hidden, shown as Ultra) after
  the UAC prompt; before it started as a normal app.
- Pause and Restart in Downloads work from the first moment of a GitHub download (while the launcher asks GitHub
  where the file is, a click was ignored).
- When the launcher starts offline, it looks for new apps on the GitHub profile again at the next check, not an hour
  later.

Other apps / launcher: nothing to do.

## 2026-12-10 · 1.17.2 (review round 4)

What changed:
- Windows' list of installed programs (a PowerShell registry read, 1-2 s of CPU) is shared for a minute by update
  checks, the folder watcher and repairs, instead of read again by each. Installs, uninstalls and "Add an installed
  program" still read it fresh.
- Remove from library is refused while the app installs or updates, and takes a waiting update of it out of the
  queue (before, the install went on for an app that was gone).
- Uninstall stops when the app could not be closed (for example a declined UAC prompt), instead of running the
  uninstaller on a running app.

Other apps / launcher: nothing to do.

## 2026-12-10 · 1.17.1 (review round 3)

What changed:
- "Update check failed: ..." on an app's page goes away when the next online check works; before it stayed until
  the app was launched. No network is no longer shown as an error at all (the launcher stays quiet offline).
- "Hide the launcher when an app starts" now works after the launcher was started with Windows; before, the whole
  session ignored it.
- The window can only ask for a normal or an Ultra start (no other start options pass through).

Other apps / launcher: nothing to do.

## 2026-12-10 · 1.17.0 (released when this PR is merged to main)

Why: Simbah asked for a full review of the launcher: list everything odd, wrong or slow, then fix it.

What changed:
- Stop, Restart and updates wait long enough for apps that log out first. New `core.stopWait(a)`: the user's
  "Seconds Stop waits", but never less than the app's own `"stopSeconds"` in `simbah-launcher.json`, 20 s for
  `gracefulStop` apps, and 20 s for Simbah Trader (= DonutTrader) by name. Before, Stop forced Simbah Trader closed
  after 5 s, so it never wrote its resume file (simbah-trader's notes of 8 and 9 Dec).
- An error of the launcher's own update (download failed) is shown in the status bar; before it was never shown.
- Downloads: a cut-off download whose part file was already whole (HTTP 416) starts again instead of failing for
  good; a network error no longer leaves the app marked as "downloading".
- Uninstall never runs while the same app installs or updates, removes a waiting update of it from the queue, and
  holds the launcher's own update from its first moment. An app with no registry key counts as uninstalled only when
  its program file is gone.
- A setup that ends without an exit code is an error, not a success.
- The same update check never runs twice at once (it runs once more right after, so no new file is missed).
- `save()` writes Windows' startup entry and `sync-folders.json` only when they change.
- The start time of an app started outside the launcher is saved, so its session time survives a launcher restart.
- "Check for updates" no longer stays greyed out when a check fails.
- With the launcher started by Windows, "Start when the computer starts" apps start after the first process check,
  so an app that already runs is not started twice.
- The tray menu is rebuilt only when it changes. A downloaded launcher setup (about 100 MB) is deleted once that
  version runs.
- The Sort menu reads Newest / A-Z / Custom (the old "Recently installed" was cut off in the sidebar).
- Removed: the unused `keepRunning` setting (apps always keep running), the unused `@electron/packager` and its
  `package` script. Electron 45.6.1 -> 45.7.0.
- `build.ps1` only builds and copies to the Desktop. It no longer commits, pushes or makes a release: GitHub Actions
  does that, and both at once made two releases. Pull requests now run the tests on GitHub too.
- Docs: README (release steps, GitHub token text, no "keep running" setting), docs/UPDATE_FORMAT.md (the launcher
  starts a running app again after an update), LAUNCHER_RULES.md and ULTRA_START.txt (`stopSeconds`).
- This PR also holds PR #1 and PR #2 (their SIMBAH-NOTES entries are below), so only this one needs merging.

Other apps / launcher:
- Simbah Trader: from 1.17.0 the launcher waits 20 s by itself. Better still, write
  `{ "ultraStart": true, "status": true, "restart": true, "stopSeconds": 20 }` to `simbah-launcher.json` in the
  setup, so any app name works. `"gracefulStop": true` only when the app watches `SIMBAH_STOP_FILE` (ULTRA_START.txt 6b).
- Every app: `"stopSeconds": <n>` in `simbah-launcher.json` if closing safely takes more than 5 s.

## 2026-12-10 · 1.16.0 (no new version: files moved only)

What changed:
- `UPDATE_FORMAT.md` moved from the repo root to `docs/UPDATE_FORMAT.md`, next to `docs/LAUNCHER_RULES.md`.
  README and `scripts/make-instructions.py` point to the new place.
- Added `GITHUB-RELEASES.md` (how a launcher release is published) and this file.

Other apps / launcher:
- Apps that link to the launcher's `UPDATE_FORMAT.md`: it is now `docs/UPDATE_FORMAT.md`.
- Seen in simbah-trader's notes (9 Dec): the launcher's Simbah Trader entry has `stopSeconds` 5 and
  `gracefulStop` false; Simbah Trader wants 20 s and a graceful stop. Not changed here.

## 2026-12-10 · no new version (1.16.0 is still the latest), repo cleanup

Why: Simbah asked to check the repos for misplaced files. LAUNCHER-GITHUB-UPDATES.md, written for the launcher, was only
in the Claude project's shared folder next to Simbah PC Optimizer's files.

What changed:
- docs/LAUNCHER-GITHUB-UPDATES.md: added unchanged (the read-only GitHub token and private-release updates). The
  launcher already does this since 1.15; the file is the original spec.

Other apps / launcher: nothing to do.
