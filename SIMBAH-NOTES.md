# SIMBAH-NOTES

Newest first. One entry per update or release: date, version, what changed, ideas, and what the other apps need to do.
Never put secrets here.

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
