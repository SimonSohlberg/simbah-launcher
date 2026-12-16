# Kebnekaise Trader: what to change for Simbah Launcher

Read LAUNCHER_RULES.md first.

## What it is today
- `Kebnekaise Trader Setup.exe`, an NSIS installer (Nullsoft 3.09), shipped in a zip.
- Product version in the exe: `2026.12.05.2229` (date and time). The launcher reads it as 2026.12.5.2229.
- The installer runs without administrator rights (`asInvoker`), so it is probably a per-user install.

## To do
1. **Version.** The date version works, as long as every release gets a higher number. The same number must go into the exe's Product version (`VIProductVersion`, or the build tool's version) **and** into the registry `DisplayVersion`. If they differ, the launcher keeps offering the same update.
2. **Setup and app must not look alike.** Kebnekaise Trader opened its setup from the launcher, because the library entry pointed at `Kebnekaise Trader Setup.exe`. The launcher now refuses that, but keep it clear: the app exe is `Kebnekaise Trader.exe` and its description (FileDescription) must not contain "Setup". The setup keeps "Setup" in its file name and description.
3. **Registry key.** Make sure the installer writes the uninstall key with a fixed name, for example `HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\Kebnekaise Trader`, with `DisplayName`, `DisplayVersion`, `DisplayIcon` (must be the app exe, never the setup or uninstaller), `InstallLocation` (the folder of the app exe) and `UninstallString`. electron-builder and most NSIS templates do this already. Check it in Windows Settings > Apps after installing.
4. **Update in place.** A new setup run over an old install must replace the files in the same folder and keep the user's data. Keep data (settings, logs, accounts) in `%APPDATA%\Kebnekaise Trader`, not in the install folder.
5. **Silent install (required).** The launcher installs updates inside itself and runs NSIS setups with `/S`. Check that `/S` shows no window at all, installs without questions, and does not start the app at the end. Without `/S` the setup keeps its normal window for people who run it by hand. Please also support `/progress "<file>"`: pass the file on to `signalbot.installer` and write a line `<percent> <step>` for each step (copying files, Python, packages, shortcuts, done). Without it the launcher can only estimate the bar from how long the last update took.
10. **Speed.** An update now takes minutes, mostly creating the Python environment and installing packages. On an update, reuse the existing `.venv` and only run `pip install` when `requirements.txt` changed (keep its hash next to the venv). Then an update is copying files only, and takes seconds.
6. **How the launcher starts it.** Kebnekaise Trader has no `.exe` of its own: it is Python (`pythonw.exe -m signalbot serve` in the app folder). The launcher starts it through the Start menu shortcut `Kebnekaise Trader.lnk` (target, arguments and working folder from the shortcut). So: always create that Start menu shortcut with exactly that name, pointing at `pythonw.exe -m signalbot serve` with the app folder as working folder, and set `InstallLocation` in the uninstall key to the app folder. The setup must never be the thing that starts the app: `Install Kebnekaise Trader.bat` and the setup keep "Install"/"Setup" in their names. `serve` must exit with code `0` when the app is already running (it does today), and print the reason for any error, because the launcher shows the last line the app printed.
7. **Stop.** Close cleanly when the window gets a close request, and end any helper processes (bots, Node, Python) at the same time. Without a window (pythonw, Ultra) no close request arrives: watch the stop file in `SIMBAH_STOP_FILE` instead (the launcher writes it on every Stop since 1.18.0, see ULTRA_START.txt 6b). If logging out takes longer than 5 seconds, raise "Seconds Stop waits" for this app in the launcher.
8. **No own autostart or silent self-update.** Today the app has its own "start at login" shortcut, the scheduled task "Kebnekaise Trader keep running" and an auto-updater. Remove start at login and the keep-running task (the launcher's "Start when the computer starts" and "Restart if it crashes" do this), and let updates come through the setup. The daily scan tasks can stay.
9. **Shipping as a zip is fine.** The launcher looks inside the zip for the setup exe. A plain `Kebnekaise Trader Setup.exe` is simpler.

## Settings in Simbah Launcher
- Add it: **+ Add > Add an installed program > Kebnekaise Trader**.
- Setup file name: `Kebnekaise Trader Setup`
- Setup options: leave empty. The launcher detects NSIS and uses `/S`.

## Release
1. Raise the version (new date and time).
2. Build the setup.
3. Check: setup exe > Properties > Details > Product version.
4. Put `Kebnekaise Trader Setup.exe` (or the zip) on the Desktop. Best: let the build script copy it there at the end of every build (`Copy-Item $setup ([Environment]::GetFolderPath("Desktop")) -Force`).

## Status in the launcher: show which stocks it scans

Write the launcher status file as described in `Simbah-Launcher-ultra-status-restart.txt` (section 5), and add `"status": true` to `simbah-launcher.json`. The status text shows what it scans right now:

- Example: `Scanning VOLV-B, ERIC-B, SAND, ABB +14 more (Stockholm), 2 signals today`
- More than about 6 names: the first ones and `+N more`. 200 characters at most; the launcher wraps long text.
- Between scans: what it waits for, e.g. `Next scan 14:30 (market open)`.
- A problem: `"state": "warning"` (or `"error"` if scanning stopped) with the reason, e.g. `Data source not answering, retrying`.
- Update it when the scan moves on (at most every 2 seconds), and at least every 30 seconds as a heartbeat.
- Stock names only: never amounts, holdings, account numbers or API keys.
- The launcher shows how long the app has run (SESSION) by itself.

## Keep the session after a restart or an update

When the launcher restarts the app (Restart application, after an update, after a crash) the session goes on: counters keep their values. See `Simbah-Launcher-ultra-status-restart.txt`, section 6 ("Session").

- Save the session counters (stocks scanned, signals today, where the scan was) with `SIMBAH_SESSION_START` in the app's data folder (e.g. `%APPDATA%\Kebnekaise Trader\session.json`), on every change (write `.tmp`, then rename).
- At start: `SIMBAH_SESSION_CONTINUED` = `1` and the same `SIMBAH_SESSION_START` = load them and continue the scan where it was. Otherwise start at 0.
