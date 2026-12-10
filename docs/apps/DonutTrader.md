# DonutTrader (Simbah V Trader): what to change for Simbah Launcher

Read LAUNCHER_RULES.md first. DonutTrader has no installer, so it uses way B (update packages). Its `.dtupdate` format already works in the launcher as it is.

## What it is today
- `app.py` plus `apex/part_1.py` ... `apex/part_5.py`, `apex/read_only.js` and `apex/parts.json` (version + sha256 per file).
- The update is `DonutTrader-<version>.dtupdate`: a zip with `manifest.json` (`"app": "DonutTrader"`, `"version"`, `"files"` with a sha256 per file). This is exactly the launcher's package format.
- The app has its own "Update" button that installs a `.dtupdate` and restarts itself.
- Settings, sales history and logs are written next to `app.py` (the `BASE` folder).

## To do
1. **Add `"versionFile": "apex/parts.json"` to `manifest.json`.** Then the launcher reads the installed version from `parts.json`, and stays right even when the app's own Update button installed the update.
2. **Add `"notes"` to `manifest.json`** with a short "What's new". The launcher shows it before updating.
3. **Keep the file list complete.** Every file in `apex/` and `app.py` must be in `files`. The launcher writes only the listed files, so `settings.json` and other data next to `app.py` are left alone.
4. **Data folder (later, recommended).** Data now lives in the program folder. That works with the launcher, but moving it to `%APPDATA%\DonutTrader` is safer: then nothing can overwrite it, and the program folder can be replaced as a whole.
5. **Stop.** The launcher asks the window to close, then ends the whole process tree (also the Node bot and the reconnect supervisor). Make sure closing the window writes the stop flags and logs out the bot. The launcher waits at least 20 seconds for this app (also as Simbah Trader) before it forces it closed, so the bot is never killed while trading. To be sure, also put `"stopSeconds": 20` in `simbah-launcher.json`.
6. **Background.** "Run in the background" in the launcher starts it with `pythonw` (no console window). The app should still work without its CMD window. If the CMD log is needed, leave the setting off.
7. **No own autostart.** Let the launcher start it with Windows.
8. **exe installs.** For an exe build (`DonutTrader.exe`), the package must contain `DonutTrader.exe` itself. The launcher warns when the package does not contain the program it starts.

## Settings in Simbah Launcher
- Add it: **+ Add > Add files** and choose `app.py` (or `DonutTrader.exe`).
- The first time you install a `.dtupdate`, the launcher remembers "DonutTrader" as its package name.
- Seconds Stop waits: `20`.

## Release
1. Raise `VERSION` in `app.py` and `version` in `apex/parts.json`.
2. Build the `.dtupdate` as today, with `versionFile` and `notes` in `manifest.json`.
3. Put `DonutTrader-<version>.dtupdate` on the Desktop or in Downloads. The launcher shows the update within a few seconds.

## Status in the launcher: show the profit

Write the launcher status file as described in `Simbah-Launcher-ultra-status-restart.txt` (section 5), and add `"status": true` to `simbah-launcher.json`. The status text shows the profit first:

- Example: `Profit: +2.4M this session, +11.8M today. Trading, 3 open orders`
- Same money format as the app (k / M). 200 characters at most; the launcher wraps long text.
- A problem: `"state": "warning"` (or `"error"` if trading stopped) with the reason, e.g. `Profit: +2.4M. Waiting: server lag`.
- Update it when the profit changes (at most every 2 seconds), and at least every 30 seconds as a heartbeat.
- Never put the account name, passwords, tokens or other secrets in the text.
- The launcher shows how long the app has run (SESSION) by itself.

## Keep the session after a restart or an update

When the launcher restarts the app (Restart application, after an update, after a crash) the session goes on: if 300 items were sold, it must still say 300 afterwards. See `Simbah-Launcher-ultra-status-restart.txt`, section 6 ("Session").

- Save the session counters (items sold, profit this session, orders) with `SIMBAH_SESSION_START` in the app's data folder (e.g. `%APPDATA%\Simbah Trader\session.json`), on every change (write `.tmp`, then rename).
- At start: `SIMBAH_SESSION_CONTINUED` = `1` and the same `SIMBAH_SESSION_START` = load them and go on. Otherwise start at 0.
- The status text then goes on with the same numbers, e.g. `Sold 300 items, profit +2.4M this session`.

## Stop in the launcher = Disconnect, then close

The launcher's Stop button must do the same as the app's own Disconnect button, and then close the app completely. See `Simbah-Launcher-ultra-status-restart.txt`, section 6b.

- Add `"gracefulStop": true` to `simbah-launcher.json`.
- Watch the stop file (`SIMBAH_STOP_FILE`, else `%APPDATA%\Simbah Launcher\control\Simbah Trader.stop`, using the app's fixed name). When it appears: run the same code as the Disconnect button (leave the Minecraft server safely, no half-done trades), save the session counters, write the status "Stopped", then exit the whole process.
- Done within 20 seconds. Closing the window or Ctrl+C also disconnects first.
- The same happens on Restart application and when the launcher closes the app for an update: the session counters are saved before it exits and loaded again at the next start.
