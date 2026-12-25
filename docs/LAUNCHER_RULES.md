# Simbah Launcher: rules for every app

Give this file, plus the file for your app, to whoever builds the app. Everything here is what Simbah Launcher expects.
For a brand-new app, docs/apps/New-app-template.md has all of this in one file, plus the GitHub releases, the repo layout and SIMBAH-NOTES.md.
The full update format is in docs/UPDATE_FORMAT.md.

## 1. Version
- One version number, in one place in the project. Numbers and dots only: `1.4.0`. Raise it for every release.
- The same number goes everywhere the launcher reads it: the setup exe's Product version, the registry `DisplayVersion`, and the update package's `manifest.json`.

## 2. Install
- **Program files** go in one install folder that never moves. Examples: `C:\Program Files\<App Name>` (for all users) or `%LOCALAPPDATA%\Programs\<App Name>` (per user).
- **User data** (settings, logs, saves, backups) goes in its own folder outside the install folder, for example `%APPDATA%\<App Name>` or `C:\ProgramData\<App Name>`. An update must never touch it.
- Register the app in Windows' list of installed apps (Uninstall registry key): `DisplayName`, `DisplayVersion`, `DisplayIcon` (the app exe), `InstallLocation`, `UninstallString`. Keep the key name the same forever. A new key name is a new app for the launcher.
- No copies: an update replaces the files in the same folder, and never installs a second copy next to the first one.

## 3. The program file
- One main exe with a fixed name, for example `SimbahPCOptimizer.exe`. Do not put the version in the file name. The launcher finds a running app by this name.
- **The setup and the uninstaller must be easy to tell apart from the app.** Their file names contain `Setup` or `Uninstall` (`SimbahPCOptimizerSetup.exe`, `Uninstall.exe`), and their exe description (FileDescription) says `Setup` too. The app exe's name and description never contain `Setup`, `Install` or `Uninstall`. The launcher refuses to start any file that looks like a setup, so an app with such a name will not start.
- In the registry, `DisplayIcon` points to the **app exe** (not the setup, not the uninstaller), and `InstallLocation` is the folder that holds the app exe. The launcher uses these two to find the program to start.
- **Apps without their own exe** (Python, .bat, Node): create a Start menu shortcut with exactly the app's name (`<App Name>.lnk`), with the interpreter as target, the arguments, and the app folder as working folder. The launcher starts the app through it. Never point it at `python.exe` alone or at an install script.
- The launcher shows the last line the app printed when it exits with an error, so print a clear reason before exiting with a non-zero code.
- Put the app icon inside the exe. The launcher shows the exe's own icon.
- Allow only one copy of the app to run (single instance). If it is started again, bring the open window to the front.
- Ask for administrator rights only if the app really needs them. If it does, put `requireAdministrator` in the exe's manifest: the launcher sees it, starts the app with a UAC prompt, and asks once more (UAC) when the user clicks Stop.

## 4. Starting and stopping
- The launcher starts the exe with its install folder as working folder, and adds the user's "Launch options" as command-line arguments. Ignore arguments you do not know instead of failing.
- **Stop:** the launcher first asks the app to close, like clicking the window's X. Save and close within 5 seconds (the user can raise this per app). After that the launcher ends the process and its child processes by force. An app that needs longer (logging out, saving its state) says so with `"stopSeconds": 20` in `simbah-launcher.json` (section 11); Stop then never waits less than that.
- Child processes (helpers, bots, servers) must end when the app ends.
- Exit code `0` means a normal exit. Any other code counts as a crash. "Restart if it crashes" in the launcher restarts it then. Closing the app's console window (or Ctrl+C in it) is no crash.

## 5. Background, tray and autostart
- "Run in the background" in the launcher starts the app with its window hidden. Support it: if there is no visible window, keep working, and add a tray icon if the user needs a way in.
- Optional: support `--background` (start in the tray, without a window). The user can add it as a launch option.
- **Do not register your own autostart** (Run key, Startup folder, scheduled task). The launcher's "Start when the computer starts" does it, so the user has one place to turn it on and off. If an older version did this, remove it in the next update.
- **Do not update yourself silently in the background.** The launcher does updates. An "Update" button inside the app is fine.

## 6. Updates
- Way A (recommended): one setup exe that installs, updates and repairs. See UPDATE_FORMAT.md, part A.
- Way B (no installer): an update package (zip with `manifest.json`). See UPDATE_FORMAT.md, part B.
- File name with the app name: `<AppName>Setup.exe` or `<AppName>-<version>.dtupdate`.
- Publish by putting the file on the **Desktop** or in **Downloads** (or a folder chosen in the launcher), or with an online `update.json`. The launcher watches these folders: a new setup shows up as "Update available" within a few seconds, with a Windows notification. A `build.ps1` that copies `<App>Setup.exe` to the Desktop at the end is enough: `Copy-Item $setup ([Environment]::GetFolderPath("Desktop")) -Force`.
- **Required: `/silent` and `/progress "<file>"`.** Updates started from the launcher happen inside the launcher: with `/silent` the setup shows no window at all (no questions, no done screen, never starts the app afterwards, exit code `0` on success) and writes progress lines to the `/progress` file. The first line comes at once: none 60 s after the setup started, and the launcher says it has not started (an antivirus may hold it) and offers Stop setup. Without `/silent` the setup keeps its own install and update window, for people who run it by hand. NSIS, Inno Setup and MSI setups get their own silent switch automatically.
- Install per user (`%LOCALAPPDATA%\Programs\<App Name>`, no administrator rights) if you can. A setup that needs administrator rights makes Windows ask first, so its automatic updates wait until somebody is at the PC, also for a bot that runs all night.
- Sending a setup to someone: put the exe in a zip (an .exe cannot be downloaded from a Claude chat). The launcher reads zipped setups too.

## 7. Before you ship
1. The version is raised.
2. Setup exe > Properties > Details shows the new Product version.
3. After installing, Windows Settings > Apps shows the new version.
4. Install over the previous version: settings are still there, and there is no second copy.
5. In Simbah Launcher: "Check for updates" shows Update, the update installs, and Launch and Stop work.

## 8. More than one PC
The launcher syncs its library through OneDrive. On another PC it finds your app by the registry key name, `DisplayName` and exe name. Keeping these fixed (rules 2 and 3) is what makes this work.

## 9. App settings between PCs (only when the user turns it on)
Each app has two switches in the launcher, per PC and never synced: "Sync settings" (this PC sends the app's settings to OneDrive) and "Receive settings" (this PC applies settings from OneDrive). Both are off by default. The app reads `SIMBAH_SYNC_DIR`, `SIMBAH_SYNC_SEND` and `SIMBAH_SYNC_RECEIVE`, or else its entry in `%APPDATA%\Simbah Launcher\sync-folders.json`. Send: write the portable settings to `<dir>\settings.json` when the user changes them. Receive: apply that file when it is newer. Never send PC-specific data (backups of original Windows values, window position, caches, logs, keys and tokens). Write atomically (temp file, then rename) and never reset to defaults on a bad read.

## 10. Releases on GitHub (the normal way)

Publish each release in the app's private GitHub repo: tag `vX.Y.Z` (same version as the setup), one asset `<AppName>Setup.exe`
(or `<AppName>Setup.zip` with only the setup inside). Never attach secrets. The user sets the repo in the launcher under the app's
"GitHub repo" field; the launcher's read-only token does the rest.

## 11. Ultra Start (gaming at the same time)

The launcher's **Ultra Start** button starts the app with `--ultra` and `SIMBAH_ULTRA=1`, at below-normal priority. The app then runs only its work (bots, trading, background jobs) with no window, animations, charts or sound. No console or cmd windows may appear. Opening the app while it runs in Ultra mode (the launcher's **Open app** starts it again without `--ultra`) must only show its window on the running copy (single instance): the work never stops or restarts. Every app should also cut CPU, GPU, memory, disk and network use where it does not hurt its main functions' speed, results or security, and never so that the app lags. An app says it supports this with `simbah-launcher.json` containing `{ "ultraStart": true }` in its install folder (other optional keys: `status`, `restart`, `gracefulStop`, `stopSeconds`). Details and tests: `docs/ULTRA_START.txt`.

## 12. Live status and Restart application

With `"status": true` in `simbah-launcher.json`, the app writes `{ "state": "ok"|"warning"|"error", "text": "...", "updated": "<UTC ISO>" }` to `SIMBAH_STATUS_FILE` (or `%APPDATA%\Simbah Launcher\status\<App Name>.json`) at least every 30 s; the launcher shows it as **Status:** while the app runs, and "No sign of life" after 90 s without an update. With `"restart": true` the launcher shows **Restart application**: a clean stop and a new start in the same mode. Details: `docs/ULTRA_START.txt`.
