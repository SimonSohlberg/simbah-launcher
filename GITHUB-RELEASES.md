# GitHub releases

Every new launcher version is published as a GitHub release in `SimonSohlberg/simbah-launcher`, with the asset
`SimbahLauncherSetup.exe`. Every running launcher finds it and offers "Update launcher".

1. Raise `version` in `package.json` (and `package-lock.json`).
2. Add an entry at the top of `SIMBAH-NOTES.md` with a "What changed:" list. It becomes the release text, and the launcher shows its first lines in the update question: start with what matters to the user.
3. Push to `main`. `.github/workflows/release.yml` runs the tests, builds `SimbahLauncherSetup.exe` and publishes
   release `v<version>` with it. A version that already has a release is skipped.
   Do this through a pull request: it runs the unit tests, clicks through the launcher on Windows (screenshots under
   "Artifacts") and installs, starts and uninstalls the real setup.
4. Check that the release `v<version>` exists and has `SimbahLauncherSetup.exe`.

Never put tokens or other secrets in the repo, the release notes or the release assets.

Local build without a release (Windows): `powershell -ExecutionPolicy Bypass -File build.ps1`. It builds
`dist-setup\SimbahLauncherSetup.exe` and copies it to the Desktop, where the running launcher offers it.
