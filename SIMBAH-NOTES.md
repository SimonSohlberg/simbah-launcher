# SIMBAH-NOTES

Newest first. One entry per change or release: date, version, what changed, ideas, and what the other apps or
Simbah Launcher need to do. Never write secrets here.

## 2026-12-10 · no new version (1.16.0 is still the latest), repo cleanup

Why: Simbah asked to check the repos for misplaced files. LAUNCHER-GITHUB-UPDATES.md, written for the launcher, was only
in the Claude project's shared folder next to Simbah PC Optimizer's files.

What changed:
- docs/LAUNCHER-GITHUB-UPDATES.md: added unchanged (the read-only GitHub token and private-release updates). The
  launcher already does this since 1.15; the file is the original spec.
- This file is new.

Before the next local build: build.ps1 pushes from the PC's local folder, so run `git pull` there first. This push to
main does not make a release, since 1.16.0 already has one.

Other apps / launcher: nothing to do.
