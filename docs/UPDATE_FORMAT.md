# How to ship updates for Simbah Launcher

This is for everyone who builds an app that runs in Simbah Launcher.
The launcher finds new versions and shows a progress bar while it installs them. If the app was running, the launcher closes it first and starts it again the same way afterwards (Ultra stays Ultra); otherwise it stays closed until the user clicks Launch.

There are two ways to ship an app. **Use way A (a setup file) when you can.** Use way B only for apps that have no installer, such as a Python script.

| | A. Setup file (recommended) | B. Update package |
|---|---|---|
| What you ship | One `MyAppSetup.exe` | One `MyApp-1.4.0.dtupdate` (a zip) |
| Good for | Normal Windows apps (.NET, Electron, C++...) | Scripts and portable folders without an installer |
| Installed version comes from | Windows' list of installed apps (registry) | The package the launcher installed last |

---

## A. Setup file (one exe that installs, updates and repairs)

This is the same approach as Simbah PC Optimizer (see its UPDATES.md). The launcher needs four things from the setup file.

### 1. A version in the exe's file properties

Set the **product version** of the setup exe to the app's version (numbers only, for example `1.4.0`). The launcher reads it from the exe without running it, so it can tell whether a setup file in the update folder is newer than what is installed.

- .NET: `<Version>1.4.0</Version>` in the .csproj or `Directory.Build.props`.
- NSIS: `VIProductVersion "1.4.0.0"`.
- Inno Setup: `VersionInfoProductVersion=1.4.0`.
- electron-builder: the `version` in package.json.

You can check it in Windows: right-click the exe > Properties > Details > Product version.

### 2. The installed version in the registry

After installing, write the normal uninstall entry that Windows' "Installed apps" list uses:

```
HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\<App Name>     (or HKCU\... for per-user installs)
    DisplayName     = <App Name>
    DisplayVersion  = 1.4.0          <- must be the same number as the exe's product version
    DisplayIcon     = "C:\Program Files\<App Name>\MyApp.exe"
    InstallLocation = C:\Program Files\<App Name>
    UninstallString = "C:\Program Files\<App Name>\Uninstall.exe" /uninstall
```

The launcher reads `DisplayVersion` to know what is installed and `DisplayIcon` to find the program to start. NSIS, Inno Setup and electron-builder write this key for you.

### 3. The setup file updates in place

Running a newer setup file over an older install must update it, and keep the user's settings and data. Running the same version again should repair it. If the app is running, the setup should close it (the launcher also closes it first).

### 4. Name the file so the launcher can match it

Put the app's name in the file name, for example `SimbahPCOptimizerSetup.exe`, `Kebnekaise Trader Setup 1.4.0.exe`. The launcher matches file names to apps by name, ignoring spaces, case and version numbers. Each app's "Setup file name" setting can change what it looks for. A zip that only wraps the setup exe (like `Kebnekaise Trader Setup.zip`) also works.

### Required: silent install with a progress bar

Updates and installs started from the launcher happen inside the launcher. The setup's own window must not appear; the user only sees the launcher's progress bar. The launcher runs your setup like this:

```
<AppName>Setup.exe /silent /progress "<file>"
```

Keep your own setup and update window for everything else: when someone double-clicks the setup, or updates from inside the app. Only `/silent` hides it. One setup exe does both.

Setups made with NSIS (electron-builder), Inno Setup or MSI are detected and get their own silent switch instead (`/S`, `/VERYSILENT /SUPPRESSMSGBOXES /NORESTART /SP-`, `/passive /norestart`). Check that it really shows no window and does not start the app. Every other setup gets `/silent /progress`, so it must support them:

- `/silent`: install without showing a window (no questions, use the existing install folder).
- `/progress "<file>"`: while installing, append lines to that text file. Each line is a percent, a space and a short text:
  ```
  5 Closing Simbah PC Optimizer
  30 Copying files
  70 Creating shortcuts
  90 Registering app
  100 Done
  ```
  These are the same steps the Simbah PC Optimizer setup already shows on its progress page, so it only has to write each step to the file as well.
- With `/silent`, never start the app at the end (no "Launch" checkbox, no auto-start). The launcher starts it again itself if it was running.
- Exit code `0` means success. Any other code is shown as an error. `1223` means the user cancelled (UAC).

Nothing has to be set in the launcher. "Setup options" can override the arguments for one app; `{progressFile}` there is replaced with a temporary file path.

---

## B. Update package (for apps without an installer)

An update package is a zip file, usually named `<App>-<version>.dtupdate`. `.zip` and `.update` also work. This is the format DonutTrader already uses.

```
DonutTrader-0.21.312.dtupdate
├── manifest.json
├── app.py
└── apex/
    ├── part_1.py
    └── read_only.js
```

`manifest.json`:

```json
{
  "app": "DonutTrader",
  "version": "0.21.312",
  "notes": "Faster trading.\nFixed the sell bug.",
  "files": {
    "app.py":           { "sha256": "b2f82d28bc41bac05b1fb909bd1dfc3cf8f9183510fb4e0db573f4acbf5e5091" },
    "apex/part_1.py":   { "sha256": "5cf74e7f239ec43f9922cb96713e0710ce85d54015a42240427f3f6609995d0d" },
    "apex/read_only.js":{ "sha256": "6bc543b017dbe14d82113ee32899fb8754659bc3c86c9bc2e052027b7d1139fb" }
  }
}
```

Rules:

- `app`: the app's update name. It never changes between versions. The launcher only installs packages whose `app` matches the app.
- `version`: numbers and dots only, for example `1.4.0` or `0.21.312`. Higher means newer.
- `notes` (optional): shown as "What's new" before the user updates.
- `versionFile` (optional): a file in the install folder that always holds the installed version, as JSON with a `"version"` key or as plain text. Use it if the app can also update itself outside the launcher, so the launcher always shows the right version. DonutTrader: `"versionFile": "apex/parts.json"`.
- `files`: every file to install, as a path relative to the app's install folder, with forward slashes. Each one needs the lowercase hex SHA-256 of its contents. No `..`, no absolute paths.
- Only the listed files are written. Files that are not listed are left alone, so user data next to the app is safe. To make sure, keep user data in another folder anyway (for example `%APPDATA%\<App>`).

How the launcher installs it: it checks every checksum first, closes the app, writes all files, and keeps a backup of every file it replaced. If anything fails, it puts the old files back, so the app never ends up half old and half new. Afterwards it starts the app again only if it was running.

Making a package (PowerShell, from the folder that holds the files). Do not use `Compress-Archive`: it drops the `apex/` folder from the paths.

```powershell
$app = "DonutTrader"; $version = "0.21.312"
$files = @("app.py") + (Get-ChildItem apex -File | ForEach-Object { "apex/" + $_.Name })
$list = [ordered]@{}
foreach ($f in $files) { $list[$f] = @{ sha256 = (Get-FileHash $f -Algorithm SHA256).Hash.ToLower() } }
@{ app = $app; version = $version; notes = ""; files = $list } | ConvertTo-Json -Depth 5 | Set-Content manifest.json -Encoding utf8
Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem
$zip = [IO.Compression.ZipFile]::Open("$PWD\$app-$version.dtupdate", 'Create')
foreach ($f in @("manifest.json") + $files) { [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, (Resolve-Path $f).Path, $f) }
$zip.Dispose()
```

---

## Publishing an update

Pick one. Both work for both ways A and B.

### Option 1: an update folder (simplest)

Put the new file (setup exe or package) on the **Desktop** or in **Downloads**. You can add one more folder per app and one for the whole launcher, for example a shared OneDrive folder or the app's `out\setup`. The launcher watches these folders and shows a new version within a few seconds, with a Windows notification. It also checks when it starts, every 15 minutes, and when the user clicks "Check for updates".

### Option 2: an online feed (real download with a progress bar)

Host the file and an `update.json` next to it on any https server (GitHub Releases, a website...). Put the address of `update.json` in the app's "Online update feed" setting.

```json
{
  "app": "DonutTrader",
  "version": "0.21.312",
  "type": "package",
  "url": "DonutTrader-0.21.312.dtupdate",
  "sha256": "<sha256 of the whole file at url>",
  "size": 425271,
  "notes": "Faster trading."
}
```

- `type`: `"package"` (way B) or `"installer"` (way A, the url points to the setup exe, msi or zip).
- `url`: https, or a path relative to `update.json`.
- `sha256`: of the whole downloaded file. The launcher refuses a file that does not match.
- `args` (optional, installers only): setup options, for example `"/silent /progress {progressFile}"`.
- `size` (optional): used for the progress bar if the server sends no length.

The SHA-256 of a file in PowerShell: `(Get-FileHash .\MyAppSetup.exe -Algorithm SHA256).Hash.ToLower()`

---

## Checklist for a new version

1. Raise the version number (one place in your project).
2. Build the setup exe (way A) or the package (way B).
3. Check: exe Properties > Details > Product version is the new number (way A).
4. Put the file in the update folder, or upload it and update `update.json` with the new version and sha256.
5. In the launcher: click "Check for updates". The app shows an **Update** button.
