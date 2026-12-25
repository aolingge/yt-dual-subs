# Dot optimization log

## 2026-12-24 — SRT cue separator regression

- Baseline: `12cad299d74a9d06cd9b84d671d205ad5e662708` (main; isolated optimization branch).
- Change: Fix local SRT import merging cues when separator lines contain horizontal whitespace; regression covers multiple separators, CRLF and multiline cue text.
- Verification in Dot cloud:
  - Baseline: node --test --test-reporter=spec tests/*.test.cjs: 405 passed; python3 -B -m unittest discover -s tests -p 'test_*.py': 14 passed; node tools/check-extension.mjs: manifest 3.12.6 and 336 localized keys verified.
  - Regression confirmed on old code: three cues separated by spaces or tabs merged into one, with the timing lines incorrectly inserted into the caption text.
  - Patched: 406 Node tests passed, zero skipped; 14 Python tests passed; the extension structure checker, node --check on both changed files, and git diff --check all passed.
  - No live-site, microphone, media, or paid translation checks were run: the change is limited to parsing local text.
- Next: review the isolated diff, then consider other independently reproducible parser edge cases. Keep live-site/paid translation validation separate from this pure parser fix. Existing open PRs #2 and #3 do not modify the two changed files.
- No main-branch change, CI configuration change, deletion or deployment.

## 2026-12-24 — second pass: invalid timestamps and reversed ranges

- Previous dot-opt: `956c1e4e68e28278fee4a7904812401d756ad5c9`.
- Changes: Reject malformed SRT timestamp ranges instead of silently shifting subtitles: start/end minutes and seconds must be valid; signed or partial/overlong timestamps are not truncated; backwards ranges are dropped before deduplication so valid cues cannot disappear. Still supports short fields and fractions, comma/dot decimals, SRT positioning after a space, cross-hour boundaries and existing zero-duration cues. Only srt.js and its synthetic tests changed in one implementation round; the caller adds the optimization log, and nothing has been pushed.
- Verification in Dot cloud:
  - Baseline exact dot-opt 956c1e4: 406/406 Node tests, 14/14 Python tests, node tools/check-extension.mjs passed (manifest 3.12.6, 336 localized keys).
  - Red: new synthetic parser tests failed 2/2 on the unchanged branch; seven malformed clock examples were accepted, normalized or truncated rather than returning null; a reversed interval became a zero-duration cue and intercepted a later valid duplicate.
  - Green: node --test --test-reporter=spec tests/srt-import.test.cjs: 11/11; node --test --test-reporter=spec tests/*.test.cjs: 408/408, no skips; python3 -B -m unittest discover -s tests -p 'test_*.py': 14/14.
  - node tools/check-extension.mjs (manifest 3.12.6; 336 localized keys), node --check srt.js, node --check tests/srt-import.test.cjs, and git diff --check all passed; no standalone ESLint/package lint config is present.
  - Exhaustive local oracle: 20,000 synthetic start/end combinations for all two-digit minute and second pairs 00–99 matched expected validity, offsets and durations.
  - Open PRs #3 (CI and docs) and #2 (popup markup and styles) do not touch these files. No live platform, browser, real subtitle, media, payment, account or translation service accessed.
- Next: review the two isolated subtitle-import commits. No real subtitle, media or live translation used.

## 2026-12-25 — Round-trip saved-sentence backups
- Shared finite 12 MiB import/export limit (normal Chrome storage.local quota 10 MiB); compact v1 fallback if pretty JSON does not fit, localized error before unusable download, original collection unchanged.
- Actual Chromium synthetic download/import using extension handlers and isolated storage: 930/930 saved sentences restored byte-identically vs zero on baseline. All 412 Node tests, 14 Python tests, 337 localization checks, exact size-limit and overflow tests passed. No actual installed extension or external video tested.

## 2026-12-25 — Preserve literal notation in imported SRT captions
- The importer now removes recognized SubRip styling and supported ASS override groups without erasing comparisons, mathematical sets, or unknown placeholders. A cue containing only a set is no longer discarded. The result remains plain text, not HTML.
- On the unchanged parser the three new regressions failed: for example, `2 < 3 und 7 > 4` became `2 4` and `{n, n+1}` was dropped. The fixed parser passed all 14 focused cases. An independently generated matrix of 2,880 synthetic cues preserved the expected wording and timing in every case.
- Full offline validation: Node 412/412 before and 415/415 after; Python 14/14 on both; manifest 3.12.6 and 337 localization keys on both. The import/display/export test drove the shipping import and export handlers, a simulated DOM and temporary in-memory storage, and re-read the resulting SRT Blob. No installed-browser session, real subtitle, media, account or translation service was used.
