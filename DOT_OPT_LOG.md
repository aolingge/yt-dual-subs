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
