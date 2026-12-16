# Night audit 2026-12-16: progress (work branch claude/project-thread-m81ljl)

Kept so the work can be picked up again if it is interrupted. Deleted when the release is out.

Done (committed on this branch):
- Own audit K1-K16 fixed (timeouts, download stall/disk full, admin uninstall, double clicks, dialogs, quit mid-install,
  single instance, notifications, queue restart, library fsync + backup, log cap, external stop names, status/stop names).
- Reviewer findings fixed: network-1..13; lifecycle-1..3,5..15; install-1..15; data-1..12 (data-13 = question for Simbah).
- New: Open log button, Stop a stuck setup, keyboard (Esc, Ctrl+F, /, F5), focus outlines, E2E smoke test.

Next (in this order):
- lifecycle-4 (crash restart for admin/re-adopted apps: needs a watcher process, maybe skip)
- Round 2 (ui, perf, security) fixed: ui-1..12, perf-1..9, perf-11, security-1..3 (perf-10 left: pre-existing, risky).
- Next: review of this branch's diff (diffA process handling, diffB sync/install/UI), fix, then SIMBAH-NOTES + PR + release
- docs (New-app-template both copies, ULTRA_START, LAUNCHER_RULES), version bump, SIMBAH-NOTES, PR, release

Tests: npm test; xvfb-run -a node test/smoke/run.js (after node node_modules/electron/install.js)
