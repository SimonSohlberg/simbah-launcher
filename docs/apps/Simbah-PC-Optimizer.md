# Simbah PC Optimizer (FrameBoost): what to change for Simbah Launcher

Read LAUNCHER_RULES.md first. This app already follows most of it (one setup exe, the registry key, data in ProgramData). The list below is what is left.

## Already right, keep it
- One `SimbahPCOptimizerSetup.exe` that installs, updates and repairs.
- `<Version>` in `Directory.Build.props`. The .NET build puts it in the exe's Product version, which the launcher reads.
- `HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\Simbah PC Optimizer` with `DisplayVersion`, `DisplayIcon`, `InstallLocation`, `UninstallString`.
- Program in `C:\Program Files\Simbah PC Optimizer`, data in `C:\ProgramData\Simbah PC Optimizer`.

## To do
1. **Name.** The `FrameBoostSetup.exe` in the project folder is an older build: its registry key is `...\Uninstall\FrameBoost` and its exe is `FrameBoost.exe`. Use only the new names from now on, and keep them forever. If both are installed on a PC, uninstall FrameBoost once, so the launcher sees one app.
2. **`/silent` (required).** The launcher runs every update with `/silent /progress "<file>"` and shows only its own progress bar. Keep the normal window when the setup is started without `/silent`. With `/silent`: run Install without showing the window: no start screen, no done screen, and do not start the app at the end. Exit code `0` on success, `1` on error. The UAC prompt still appears, which is fine.
3. **`/progress "<file>"`.** On the progress screen, the setup already goes through these steps. Also add each step as a line to that file:
   ```
   5 Closing Simbah PC Optimizer
   20 Copying files
   65 Creating shortcuts
   85 Registering app
   100 Done
   ```
   (`File.AppendAllText(path, $"{percent} {text}\n")`; skip it when no `/progress` was given.)
4. **Setup and app must not look alike.** The launcher opened the setup instead of the app because the entry pointed at the setup. It now refuses to start anything that looks like a setup. Keep: the setup's FileDescription contains "Setup" (it does: `FrameBoostSetup`), `Uninstall.exe` keeps its name, the app exe `SimbahPCOptimizer.exe` has no "Setup" in its name or description, and `DisplayIcon` points to `SimbahPCOptimizer.exe`.
5. **Closing the app for an update.** The setup kills the app by process name. That is fine. The launcher also asks the app to close first.
6. **Admin.** The app asks for administrator rights on every start (`requireAdministrator`). The launcher reads that from the exe, starts it with the UAC prompt, and asks once more when you click Stop. Nothing to change.

## Settings in Simbah Launcher
- Add it: **+ Add > Add an installed program > Simbah PC Optimizer**.
- Setup file name: `SimbahPCOptimizerSetup`
- Setup options: leave empty. The launcher uses `/silent /progress` by itself.
- Nothing else is needed for updates: `build.ps1` copies the new setup to the Desktop, and the launcher shows "Update available" a few seconds later.

## Release
1. Raise `<Version>`.
2. `powershell -ExecutionPolicy Bypass -File build.ps1`
3. Done: `build.ps1` puts `SimbahPCOptimizerSetup.exe` on the Desktop, and the launcher shows the update.
