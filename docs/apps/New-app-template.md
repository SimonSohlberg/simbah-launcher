# New app: checklist for Simbah Launcher

Use this for every new app. The details are in the rules and the update format below.

- [ ] One version number in one place. Numbers only (`1.0.0`). Raised for every release.
- [ ] One setup exe, `<AppName>Setup.exe`, that installs, updates and repairs (way A). An update package is only for apps without an installer (way B).
- [ ] The setup exe's Product version = the app version.
- [ ] Uninstall registry key with a fixed name: `DisplayName`, `DisplayVersion` (= the app version), `DisplayIcon`, `InstallLocation`, `UninstallString`.
- [ ] Program in one fixed install folder. User data in `%APPDATA%\<App>` or `C:\ProgramData\<App>`, never touched by updates.
- [ ] The update replaces the files in the same folder. No second copy.
- [ ] Main exe with a fixed name (no version in the name), with the icon inside.
- [ ] Single instance: a second start brings the open window to the front.
- [ ] Closes cleanly within 5 s when the window gets a close request. Child processes end with it.
- [ ] Exit code 0 on a normal exit.
- [ ] Works when started with a hidden window (the launcher's "Run in the background"). Tray icon if needed.
- [ ] No own autostart, and no silent self-update.
- [ ] Administrator rights only if really needed.
- [ ] Setup supports `/silent` (no window at all, does not start the app) and `/progress "<file>"`. Without `/silent` it keeps its own window.
- [ ] Release: the build script copies the setup exe to the Desktop (`Copy-Item $setup ([Environment]::GetFolderPath("Desktop")) -Force`), or update the online `update.json`.
