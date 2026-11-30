# Final full-surface RTL verification — feat/locale-writing-direction @ c0de5a16d1

Date: 2026-11-30. Test-only build of the branch, fa RTL locale injected through the branch's locale
API, Playwright harness at 1440 and 390 px. Live host/profile/3080 untouched.

## Verdict: PASS (full breadth)

- `<html dir="rtl" lang="fa">` set on locale selection and survives reload.
- Main layout mirrors (sidebar x=1168..1432 at 1440); account menu inside the viewport; Settings
  internals mirror; document horizontal overflow: 1440=1440, 390=390.
- 390 px header toggles at opposite inline corners: RTL opener x=350..378, right expander x=12..40
  (LTR unchanged 12/350).
- Font-size readout `14 px` (dir=ltr isolated run), row still mirrored.
- Gate on this tip: 47 client packages gated, violations [] / stale [], 33 gate tests.

## Scope note

The rendered harness samples the conversation, composer, sidebar, account menu, Settings, and the
390 px header. Breadth-only surfaces (trajectory timeline, schedule popovers, dockkit panes,
plugin manager, subagent catalog, model selection, directory picker) are converted and gated but
not visually exercised here; OS caption paths and Electron Desktop need a human pass.

## Artifacts

`metrics.json`, `harness.log`, `build.log`, and LTR/RTL screenshot pairs `01..09`.
