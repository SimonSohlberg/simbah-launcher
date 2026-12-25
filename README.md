# Simbah Launcher

A desktop launcher for my own apps: a library, start and stop, updates with a progress bar, and per-app settings
(run in the background, start with Windows, restart after a crash). Quitting the launcher closes every app it runs
(and what they started); a launcher update leaves them running.

- Run from source: `npm install`, then `npm start`.
- Tests: `npm test`. Smoke tests that click through the real app: `node test/smoke/run.js`, `features.js` and `robust.js` (see the top of run.js). `self-update.js` tests the real setup on Windows (see `.github/workflows/release.yml`).
- Release: see [GITHUB-RELEASES.md](GITHUB-RELEASES.md). Changes: [SIMBAH-NOTES.md](SIMBAH-NOTES.md).
- The setup (`installer/installer.nsi`) installs per user to `%LOCALAPPDATA%\Programs\Simbah Launcher`, needs no admin, and supports `/S` (silent) and `/progress "<file>"`. It always opens the launcher again when it is done.
- How apps ship updates: see [docs/UPDATE_FORMAT.md](docs/UPDATE_FORMAT.md).

Data (library, settings, backups of replaced files) is stored in `%APPDATA%\Simbah Launcher`.

## Full screen or a window
F11, the button in the top bar, or Settings > "Full screen" switches between full screen and a normal window (Esc also leaves full screen). The launcher opens the same way next time, with the same size and place. Per PC, never synced.

## Mouse and keyboard
- Right-click an app in the list for its menu: Launch, Stop, Update, Check for updates, Open install folder, Open log, Repair, Uninstall and more.
- `Ctrl+F` or `/` searches, `Enter` opens the first hit, the arrow keys walk through the list, `F5` checks for updates, `F11` is full screen.

## When something goes wrong
- What stops the launcher from doing its work shows in a bar at the top (library cannot be saved, launcher update not started, GitHub token missing or expired). What concerns one app shows on its page.
- Settings > **Open the launcher's log** opens `%APPDATA%\Simbah Launcher\launcher.log`: starts, stops, installs and errors (at most 1 MB, plus the 1 MB before it). It never holds a token. **Open log** on an app's page shows what the app itself printed.

## Move the library with a .json file
Without OneDrive, or to a PC with another account. The **?** button > step 3, **+ Add** > "Import my library from another PC", or Settings > "Move my library..." opens the page with every step:
1. On the PC with the apps: **Export library...** saves `Simbah Launcher library <date>.json`. Tick "Take my GitHub token along" to put the token in the file too, locked with a password (scrypt + AES-256-GCM). Without that the file holds no secrets.
2. Copy the file to the other PC (USB stick, OneDrive, Google Drive, mail).
3. There: **Import library...**, or drop the file on the window. Then click Install on each app.

Importing never removes anything: apps that are only on this PC stay, and the same app (same id, GitHub repo or name) is updated, not added twice. Paths of programs are never taken from the file. A copy of another PC's `library.json` or `library-sync.json` works too.

## Library on more than one PC
When OneDrive is set up, the launcher keeps a copy of the library and settings in `OneDrive\Simbah Launcher\library-sync.json`. Another PC with the same OneDrive gets the same apps and settings.
- "Start when the computer starts" and "Restart if it crashes" are per PC and never synced or exported: a bot starts only where you turned it on. A new PC begins with both off.
- Paths stay per PC. On the other PC the launcher finds each app in the installed programs list, or in OneDrive if the app lives there.
- An app not installed on this PC shows **Install**. It installs from a setup found in Desktop, Downloads or the update folders.
- Removing an app on one PC removes it on the others.
- Turn it off in Settings > "Sync my library with my other PCs".

## Uninstall and old versions
- **Uninstall** removes the program but keeps it in the library, with its settings and an **Install** button. The newest setup of every app is kept in `%APPDATA%\Simbah Launcher\setups` on this PC, so Install works later. Other PCs get the setup from the app's GitHub releases. OneDrive only syncs the library and the app settings.
- **Remove from library** is the only way to take an app out of the list.
- **Clean up old versions** (top bar, or per app under Manage) moves old setups and update files to the Recycle Bin, after showing the list. The newest setup and update file of each app stay. The setups the launcher kept for apps that are no longer in the library are in the list too. Renamed apps count as one app (Simbah Trader = DonutTrader = Apex Trader, Simbah PC Optimizer = FrameBoost).

## Performance mode
For gaming: running library apps (and what they started) get "below normal" priority, the launcher itself too, it checks for running apps every 15 s instead of 4 s (10 s when its window is not used, 30 s in the tray with nothing running), and it shows no animations. Apps keep running. Installs, updates and OneDrive sync are never paused. Turn it on in Settings or the tray menu, or list program names (`cs2.exe, ...`) that turn it on while they run. Apps that run as administrator keep their priority.

## Updates from GitHub (private releases)

1. Settings > GitHub token > **Create a token on GitHub** opens GitHub's page, already filled in (read-only, 366 days). Choose
   "All repositories" there, click "Generate token" and copy it. Back in the launcher, **Paste and save** takes it from the
   clipboard, tests it and says how many private repos it opens. A bar at the top says when the token is missing or expired.
   The token is stored encrypted (Windows DPAPI via Electron safeStorage) in `%APPDATA%\Simbah Launcher\github-token.bin`
   and is only ever shown masked. It is never written to settings, logs or synced files. It is per PC and never synced:
   enter it once on every PC.
2. In each app's settings, set "GitHub repo" to `owner/repo`.
3. The launcher checks `releases/latest`. The tag `vX.Y.Z` is the version. The asset is the app's setup (`<AppName>Setup.exe` or a zip with it).
   It is downloaded, checked against the sha256 digest when GitHub provides one, and installed silently like any other update.

## Apps from GitHub

Every repo on the owner's GitHub profile (`SimonSohlberg`) whose latest release has a setup (`*Setup.exe`, `.msi` or a zip) shows up in the library by itself, with **Install**. An app that is already there is linked to its repo. Checked once an hour; private repos need the GitHub token. Remove a repo's app from the library and it stays away (also on the other PC).

App icons are kept in the library and synced, so they stay when an app is uninstalled or not installed on a PC yet.

## Library order

The **Sort** menu above the app list: **Newest** (last install or update on this PC first, apps not installed here last), **A-Z**, or **Custom**: drag apps in the list into your own order. The custom order syncs to your other PCs with the library. The **⇅** button reverses the order (A-Z becomes Z-A, newest becomes oldest). Apps not installed on this PC are always at the bottom; the **⊘** button hides them. Clicking an app in the list while Downloads is open goes to Library.

## First time on a new PC

The launcher opens a **Getting started** guide on its first start (the **?** button opens it again). Each step shows a check mark when it is done on this PC:

1. Install Simbah Launcher (`SimbahLauncherSetup.exe` from the GitHub release).
2. Sign in to OneDrive with the same account as on the other PC and let it sync. The library comes over by itself.
3. The apps appear in the library. A new app: **+ Add**, or drop its setup on the window.
4. Click **Install** on each app. The setup comes from the app's GitHub release and runs silently with the launcher's progress bar.
5. GitHub token: only needed for private repos (**Add the token...** shows the steps). Public repos work without one.
6. Optional: per app, "Sync settings" on the PC with the right settings and "Receive settings" on the new PC.

## Releases

See [GITHUB-RELEASES.md](GITHUB-RELEASES.md): raise `version` in package.json and push to `main`. GitHub Actions
(`.github/workflows/release.yml`) runs the tests, builds `SimbahLauncherSetup.exe` and publishes release `v<version>`.
Every launcher then offers the update. Pull requests only run the tests. The release text is "What changed" of the top entry in SIMBAH-NOTES.md. `build.ps1` builds a setup on this PC for
testing, without a release.

## Safe updates

- The launcher's own update always waits until no app is installing, updating or uninstalling. While its setup starts, app updates are refused with a message.
- The launcher closes for its own update only when the setup says that it works. A setup that an antivirus holds back leaves the launcher open, with a message after 2 minutes. "Install updates automatically" tries each launcher version once.
- An automatic app update that needs administrator rights waits until the PC is used: Windows asks first, and gives up after 2 minutes. Until then the app keeps running.
- With the launcher's window open, the setup shows its own window with a progress bar until the new version is there. In the tray or minimized nothing is shown. The launcher comes back the way it was: open, minimized or in the tray.
- The setup moves the old version aside first. If the new one cannot be copied (disk full), the old one comes back and starts.
- An interrupted download goes on where it stopped (same file and version only, checked with sha256 or size at the end).
- An install that was cut off (launcher closed, crash, power loss) runs again once from the start at the next launch. A second cut-off asks you to click Update.
- **Repair...** (per app, under Manage) installs the app again with its newest setup on this PC, or its latest GitHub release. Settings and data are kept.

## Download queue

Only one install or update runs at a time. Clicking Update (or Install, Repair, Update all) on more apps puts them in the queue, in order. In **Downloads**:
- the running one: **Pause** (the download stops and goes on from where it was) or **Restart** (downloads again from 0). A setup that is already installing finishes first.
- waiting ones: **Pause/Resume**, **⤒** next in line, **▲ ▼** move, **✕** remove.
The launcher's own update waits until the queue is empty (paused items do not hold it up).
