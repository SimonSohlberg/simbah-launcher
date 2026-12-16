# Night audit 2026-12-16: progress (work branch claude/project-thread-m81ljl)

Kept so the work can be picked up again if it is interrupted. Deleted when the release is out.

Done (committed on this branch):
- Own audit K1-K16 fixed (timeouts, download stall/disk full, admin uninstall, double clicks, dialogs, quit mid-install,
  single instance, notifications, queue restart, library fsync + backup, log cap, external stop names, status/stop names).
- Reviewer findings fixed: network-1,2,4,5,7,8,9,10,12 (part); lifecycle-3,5,8,11.
- New: Open log button, Stop a stuck setup, keyboard (Esc, Ctrl+F, /, F5), focus outlines, E2E smoke test.

Next (in this order):
- lifecycle-1/12/13/10/15/14/2/9/7/6 (pid tracking for non-exe apps, stale tasklist, session reset, play time,
  stop file on every Stop, per-app leftover cleanup, tray click while busy, setup flag file)
- network-3/6/11/13, then install-*, data-*, ui-*, perf-*, security-* findings
- docs (New-app-template both copies, ULTRA_START, LAUNCHER_RULES), version bump, SIMBAH-NOTES, PR, release

Tests: npm test; xvfb-run -a node test/smoke/run.js (after node node_modules/electron/install.js)
