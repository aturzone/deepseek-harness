# Rendered RTL evidence — `feat/locale-writing-direction` @ `d29c99833b`

Date: 2026-11-30. Worker: `rtl-render` (task-14). Scope: `.worktrees/rtl-render` + `.tools/rtl-render/`; the live `~/.dsh`, the running `dsh-web.service`, and port 3080 were not touched. No public posts, no pushes.

## Verdict

The branch's direction plumbing works in a real browser: with an RTL language active, `<html dir="rtl">` and `<html lang="fa">` are set immediately and survive reload; the main layout and the sampled high-traffic surfaces mirror correctly with no document-level horizontal overflow at 1440 px or 390 px. Two rendered defects remain and both sit in packages outside the branch's converted set (`LOGICAL_CSS_PACKAGES`: ui-chat, ui-primitives, ui-conversation, ui-layout, ui-attachment, locale, ui-commands, ui-input-trigger). Both are worth a human look before landing:

1. **Narrow header overlap (candidate defect, `ui-sidebar`/`ui-sidebar-right`/header).** At 390 px in RTL, the main `Open sidebar` and `Open right sidebar` buttons occupy the same top-left rect (`x=12, y=11, 28×28`); LTR puts them at opposite corners (`x=12` and `x=350`). Only one icon is visually distinguishable in the RTL screenshot.
2. **Font-size value/unit reorder in Settings (defect, `ui-theme`).** The RTL control renders `px 14` (`px` at x=381–396, `14` at x=431–449) while LTR renders `14 px` (991–1009, 1044–1059). Both text nodes compute `direction: rtl` with `unicode-bidi: normal` and no `dir` override; the flex row mirror leaves the value group in reversed visual order.

## Evidence summary

| Check | LTR | RTL (`fa`) | Result |
|---|---|---|---|
| `<html dir>` / `lang` | `ltr` / `en` | `rtl` / `fa` | pass |
| Direction after reload | — | `rtl` / `fa` (screenshot 08) | pass |
| Document horizontal overflow @1440 | scrollWidth 1440 = clientWidth | 1440 = 1440 | pass |
| Document horizontal overflow @390 | 390 = 390 | 390 = 390 | pass |
| Main sidebar | `x=8, w=264, right=272` (left) | `x=1170, right=1434` (right) | mirrors |
| Composer column | `x=469–1240` | `x=200–971` | mirrors |
| Composer controls | attach left, send right | send left, attach right | mirrors |
| Account menu | `x=12–136`, inside viewport | `x=1304–1428`, inside viewport | mirrors, unclipped |
| Settings dialog body | scrollWidth 824 = clientWidth | 824 = 824 | no horizontal scroll |
| Settings internals | nav/title left, close right; rows label left, control right | nav/title right, close left; rows label right, control left | mirrors |
| Font-size control | `14` then `px` | `px` then `14` | **defect** |
| Narrow header toggles @390 | nav toggle x=12, right-sidebar toggle x=350 | both x=12 (overlap) | **candidate defect** |
| Off-canvas hidden panel | not detected in these states | 4 nodes at `x=-648..0` ("Empty pane", `ui-sidebar-right`) | observation, not visible |

Additional observations:
- Mixed-direction draft (`RTL check: سلام دنیا — mixed English and فارسی`) stays content-directed LTR in both documents; a Persian-only draft right-aligns in both. Composer input direction is content-driven, as expected.
- Settings Appearance cards mirror their order in RTL (`System, Dark, Light` vs `Light, Dark, System`). Conventional RTL mirroring; flag for design review if option order is meant to be invariant.
- The hidden right-sidebar `Empty pane` panel parks off-canvas to the left in RTL (x=-648..0) and is not visible in any capture; likely the closed dock's physical slide geometry (the branch records a physical drawer-slide exception). No pixels and no document overflow; low-confidence non-issue.

## Method

- Worktree: `.worktrees/rtl-render` at `d29c99833b` (alpha.3 base). `pnpm install --frozen-lockfile` (5.4 s).
- Built the Web artifacts: `pnpm run build:artifacts` — 8/8 gates pass, 131.94 s, "recorded 408 client artifact(s)" (`build.log`).
- **RTL locale injection (test-only):** the built client bundle `packages/client/locale/lib/client.js` is injected with one extra effect after the shipped-language loop:
  `ctx.effect(() => locale.addLanguage({ id:'fa', label:'فارسی', fallback:'en', direction:'rtl' }), …)`.
  This calls the branch's public `addLanguage` API at runtime. It is a build-artifact patch, not a source change and not part of the branch; `apply-fa-locale-patch.py` reproduces it. (A real scratch-profile client plugin would need a workspace package + profile install; the built-bundle injection is the smallest way to exercise the same client runtime.)
- **Boot:** the repository's assembled-Web Playwright lane (`apps/web/tests/scaffold.ts`, `launchWebScaffold`) rather than a separately launched `dsh web --port 3199`. This is the sanctioned fallback from the task: it boots the real base + web-app bundle layers, built `apps/web/dist`, real HTTP/WebSocket, a temp workspace, and an **isolated temp `DSH_HOME`**, with an ephemeral loopback port (port 0). It is hermetic and keyless; it never reads or writes the live profile. The deviation from the suggested scratch-server route is deliberate and recorded here.
- **Browser:** Playwright 1.61.1 with `executablePath=/home/atur/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome` because the lane's pinned revision `chromium_headless_shell-1228` is absent from this host; `RTL_CHROMIUM` overrides it. Chromium 1255 drove navigation, screenshots, and the accessibility clicks without errors.
- Flow: boot at 1440×960 → create a workspace → type a mixed draft → capture LTR → open account menu → open Settings → select `فارسی` in the Language row → capture RTL states → reload and assert persistence → capture 390×844 narrow states.
- Heavy-command guard: every install/build/Playwright step ran under `flock -w 1800 …/heavy.lock env NODE_OPTIONS=--max-old-space-size=4096`, one at a time, never background. Preexisting free RAM was ~8.1 GB and swap ~5.3 GB (under the 8 GB swap ceiling) on every step; post-build avail was 8.2 GB, swap 5.3 GB. No memory block occurred.

## Screenshots (`/home/atur/Workspace/deepseek-harness/.tools/rtl-render/`)

- `01-ltr-welcome.png` — initial LTR welcome/composer.
- `02-ltr-conversation.png` — LTR session composer, mixed draft.
- `02b-ltr-composer-fa.png` — LTR document, Persian-only draft (content-aligned right).
- `02c-ltr-narrow.png` — LTR at 390×844.
- `03-ltr-account-menu.png` — LTR account menu.
- `04-ltr-settings.png` — LTR Settings (Language row, Appearance, Font size, Chat experience).
- `05-rtl-conversation.png` — RTL session composer, mixed draft (pair of 02).
- `05b-rtl-composer-fa.png` — RTL document, Persian-only draft right-aligned in the mirrored composer (pair of 02b).
- `06-rtl-account-menu.png` — RTL account menu (pair of 03).
- `07-rtl-settings.png` — RTL Settings (pair of 04; shows the `px 14` reorder).
- `08-rtl-after-reload.png` — clean composer after reload: `dir=rtl`, `lang=fa` persist; the draft was cleared before the reload.
- `09-rtl-narrow.png` — RTL at 390×844 (pair of 02c; shows the single top-left header control).

Also: `metrics.json` (the measurements above), `run.log`, `debug-controls-narrow.log`, `debug-controls-wide.log` (ARIA names and rects for the toggles), `rtl-render.e2e.ts` (spec), `apply-fa-locale-patch.py`, `build.log`.

## What still needs a human visual pass

- Confirm the two defects and decide the fix owners: narrow header toggle (physical-side coupling at small widths; `ui-layout`/header) and Font-size value/unit order (`ui-settings`, not in the branch's converted package list — likely `dir="ltr"` or bidi isolation on the numeric group).
- Surfaces this run did not exercise: assistant/user message bubbles and markdown/code blocks, tool-call cards, attachments, context menus, hover cards, dialogs other than Settings, toasts, command palette, sidebar drawers/overlays at other widths, keyboard focus traversal, scrollbars.
- Translated RTL copy: `fa` has no dictionaries here, so all copy falls back to English. Real Persian/Arabic/Hebrew strings change line lengths and bidi runs; re-run with a translated pack before claiming text-level RTL quality.
- Native Desktop (`Electron <webview>`) rendering is not covered; this is Web only.
- Visual judgement of the screenshots themselves: I reviewed them, but a human should confirm the two flagged findings and the Appearance-card order.

## Reproduction

```sh
# from /home/atur/Workspace/deepseek-harness
git worktree add .worktrees/rtl-render d29c99833b
cd .worktrees/rtl-render
source ../.tools/env.sh
flock -w 1800 ../.tools/heavy.lock env NODE_OPTIONS=--max-old-space-size=4096 CI=true pnpm install --frozen-lockfile
flock -w 1800 ../.tools/heavy.lock env NODE_OPTIONS=--max-old-space-size=4096 pnpm run build:artifacts
python3 ../.tools/rtl-render/apply-fa-locale-patch.py
cp ../.tools/rtl-render/rtl-render.e2e.ts apps/web/tests/
flock -w 1800 ../.tools/heavy.lock env NODE_OPTIONS=--max-old-space-size=4096 DSH_SNAPSHOT=replay \
  pnpm exec vitest run --config vitest.web.config.ts apps/web/tests/rtl-render.e2e.ts
```

`RTL_OUT` overrides the artifact directory (default `.tools/rtl-render`); `RTL_CHROMIUM` overrides the Chromium executable. The injected `fa` row disappears on any rebuild that rewrites `lib/client.js`; rerun the patch script.

## Caveats

- The RTL language is test scaffolding, not a shipped language pack; no branch source files were modified or committed in the worktree.
- The assembled-Web scaffold is not a substitute for a standalone `dsh web` smoke against a scratch profile; it exercises the same built client bundles and host composition but skips launcher/profile concerns.
- One Chromium version mismatch (1.61.1 driver vs 1255 browser) was bypassed with an explicit executable; all captures and assertions completed without page errors surfaced by the spec.
- The scripted draft replacement (`Control+A` then type) sometimes appended instead of replacing in the RTL pass; final captures clear the draft explicitly first. This is a test-gesture limitation, not characterized as a product bug without a manual keyboard pass.
- `fa` has no translated dictionaries, so `<html lang="fa">` with English fallback; direction/layout evidence is valid, translated-copy evidence is not.
- The screenshots contain only the local fixture workspace and UI chrome; no secrets.
