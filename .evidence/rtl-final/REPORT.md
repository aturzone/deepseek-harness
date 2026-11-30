# Final rendered RTL verification — feat/locale-writing-direction @ 309eb88c9f

Date: 2026-11-30. Test-only run: built Web artifacts from the branch, injected the `fa` RTL locale
through the branch's locale API, ran the saved Playwright harness at 1440 and 390 px. Live `~/.dsh`,
`dsh-web.service`, and port 3080 were not touched.

## Verdict: PASS

| Assertion | Result |
|---|---|
| `<html dir="rtl" lang="fa">` on selecting the RTL locale | pass |
| Direction survives reload | pass |
| Document horizontal overflow @1440 / @390 | 1440=1440, 390=390 (none) |
| Main layout mirror (sidebar x=1168..1432; composer 200..971) | pass |
| Account menu inside viewport in RTL (1304..1428) | pass |
| Settings internals mirror; dialog scrollWidth=clientWidth | pass |
| **Defect 1 fixed** — 390px header toggles at opposite inline corners | RTL: opener x=350..378, right expander x=12..40; LTR: opener 12, expander 350 |
| **Defect 2 fixed** — Font-size readout order | RTL readout `dir=ltr`, `14` x=408 before `px` x=461; row still mirrors |
| Row still mirrors / no document overflow after fixes | pass |

Screenshots: `01..09` pairs (LTR/RTL), `09-rtl-narrow.png` (fixed header), `07-rtl-settings.png`
(fixed font readout). Metrics: `metrics.json` (includes `rtl-narrow-header-toggles` and
`rtl-font-size-readout` entries).

## Still needs a human/Electron pass

- Real Persian/Arabic dictionaries (the harness uses `fa` with English fallback — direction/layout only).
- Electron Desktop window chrome; darwin/Windows caption paths; keyboard focus traversal; scrollbars.
- Surfaces outside the sampled set: tool cards, toasts, command palette, other dialogs, attachments.
- Static screen readers / bidi quality with translated copy.
