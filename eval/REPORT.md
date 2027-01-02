# C10 Evaluation Report: `pdf-diffcheck` Deterministic Revision Comparison

- **Repository evaluated:** `Displacedtex/pdf-diffcheck` (public fork of `chichoarea/PDF-diffcheck`, commit base `main`)
- **Evaluation branch:** `cloud/c10-diffcheck-eval`
- **Scope:** Evaluate `pdf-diffcheck`'s deterministic comparison engine as an independent second-opinion challenger for drawing-sheet revision comparison, with the external AI transport (`src/core/ai/`, `public/ai.html`) strictly excluded.
- **Data boundary:** 100% synthetic drawing-sheet PDF pairs generated clean-room with fictional project names (`OAKRIDGE CIVIC ANNEX`, `MAPLE CREEK PAVILION`, `CEDAR RIDGE WORKSHOP`) plus the fork's own synthetic generators (`scripts/gen-fixtures.mjs`, `scripts/gen-shifted.mjs`, `scripts/gen-stress.mjs`).

---

## Executive Recommendation: **TRIAL**

**Recommend a scoped `TRIAL` (shadow-mode headless challenger, AI transport excluded) before committing to full adoption.**

Why **Trial** (neither Reject nor immediate Adopt):
- **Strong technical fit for a deterministic second opinion:** On all 9 core synthetic drawing-sheet scenarios (`01-moved-element` through `09-unchanged-sheet`), the headless deterministic pipeline achieved **11/11 (100%) detection, 0 missed changes, 0 false positives, 9/9 correct page pairing, and 9/9 correct sheet identity** — while producing structured semantics (grid-axis coordinates, room proximity, ruled table `[Row] × [Column]` diffs, shift vectors, and title-block field detection) without calling any LLM.
- **Clean licensing and provably zero egress:** Apache-2.0 licensed, 5 direct runtime dependencies (all permissive), strict CSP (`connect-src 'self'`), and a single isolated `fetch()` call (`public/ai.html:32`) that is never loaded unless a user manually enters an API endpoint and key. Our headless Node harness does not import `src/core/ai/` and confirmed **0 network calls** under a runtime `fetch` guard.
- **100% repeatable:** Two independent full runs of the 14-case evaluation suite (including the 100,000-segment A1 stress benchmark) produced an identical normalized SHA-256 digest (`3cca5472937fccb6a321669a6c2b43890ad5691087495b6c4b1618b0830deda5`).
- **Why Trial first instead of immediate Adopt:** We observed concrete operational limits that need shadow-mode validation on real CAD exports before full adoption:
  1. **Reordered sheets in a single compiled PDF** break monotonic page pairing (`10-reordered-sheets`: 2 false-positive page-level add/remove items).
  2. **Pixel residual sensitivity to host font substitution** when PDFs rely on unembedded fonts (reproduced in the fork's own `src/engine/house.test.ts` on Linux with `NotoSerifCJK-Bold.ttc` fallback).
  3. **High latency on extreme vector density** (~66–68 s single-threaded on a 100k-segment A1 sheet).

---

## 1. Source, License, Dependency & Network Audit

### License & Attribution
- `LICENSE`: **Apache License, Version 2.0** (January 2004).
- `NOTICE`:
  ```text
  PDF-diffcheck
  Copyright 2026 chichoarea
  https://github.com/chichoarea/PDF-diffcheck
  ```
- `package.json`: `"license": "Apache-2.0"`.
- Build-time enforcement: `vite.config.ts` uses `rolldown-license-plugin` with a strict allowlist (`MIT`, `ISC`, `BSD-2-Clause`, `BSD-3-Clause`, `Apache-2.0`, `0BSD`), failing the build on any unlicensed or copyleft bundled dependency, and emits `dist/THIRD-PARTY-LICENSES.txt` (including `pdfjs-dist` data file notices and Octicons MIT).

### Dependencies (`package.json` & `package-lock.json`)
- **Direct runtime dependencies (5):**
  - `diff@9.0.0` (`BSD-3-Clause`)
  - `pdfjs-dist@^6.5.438` (`Apache-2.0`)
  - `pixelmatch@8.0.0` (`ISC`)
  - `react@^19.3.1` (`MIT`)
  - `react-dom@^19.3.1` (`MIT`)
- **Transitive runtime packages (14):** `scheduler` (`MIT`), `pngjs` (`MIT`), and `@napi-rs/canvas` + platform prebuilds (`MIT`, used by `pdfjs-dist` for Node canvas rendering). **Zero copyleft runtime dependencies.**
- **Dev-only dependencies:** 12 `MPL-2.0` entries in `package-lock.json` are all `lightningcss` (dev-only Vite CSS bundler; not shipped in runtime bundles). Only `fsevents` (macOS optional dev dep) declares an install script.

### Network Calls & AI Isolation Verification
- **Strict page CSP (`vite.config.ts:14-25`):** Production builds inject:
  `default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; style-src 'self'; img-src 'self' blob: data:; font-src 'self' blob: data:; connect-src 'self'; frame-src 'self'; base-uri 'none'; form-action 'none'`.
- **Workers inherit CSP:** `src/worker/spawn.ts` spawns `pipeline.worker.ts`, `pictures.worker.ts`, and `pdf.js` parse/render workers via `blob:` URLs so workers inherit the page's `connect-src 'self'` policy.
- **Self-hosted `pdf.js` assets:** `scripts/copy-pdfjs-assets.mjs` copies `cmaps`, `standard_fonts`, `wasm`, and `iccs` from `node_modules/pdfjs-dist` into `public/pdfjs/`, loaded relative to `document.baseURI` (browser) or local filesystem (Node). No CDN fetches exist.
- **Zero browser persistence:** No `localStorage`, `sessionStorage`, `indexedDB`, or `document.cookie` usage exists anywhere in `src/` or `public/`.
- **Single network egress point:** Exhaustive grep across `src/`, `public/`, and `index.html` confirmed **only one `fetch()` call in the entire repository**: `public/ai.html:32`.
  - `public/ai.html` is a hidden, sandboxed `<iframe>` (`sandbox="allow-scripts"`, opaque origin) with a hash-pinned script CSP and dynamically narrowed `connect-src ${origin}`.
  - It is instantiated **only** via `openWayOut()` (`src/ui/wayOut.ts`), which is called **only** by `loadModels()` and `useAi().start()` (`src/ui/useAi.ts`) after a user explicitly opens `AiDialog`, supplies a URL + API key (+ model), and clicks a button.
  - `src/core/pipeline.ts` and all deterministic comparison modules have **zero imports** from `src/core/ai/`.
- **Hardening note for deployment:** If ever deployed as a web tool internally, removing `public/ai.html`, `src/core/ai/`, `src/ui/wayOut.ts`, `src/ui/useAi.ts`, and `src/ui/AiDialog.tsx` and setting `frame-src 'none'` eliminates the only egress path completely without affecting the comparison engine. For headless backend/CLI challenger use, invoking `runPipeline()` directly never touches `src/core/ai/` or `public/ai.html`.

---

## 2. Build & Existing Test Suite Verification

Environment: Ubuntu 24.04 Linux VM, Node `v22.23.5`, npm `12.2.2`.

| Check | Command | Outcome | Notes |
|---|---|---|---|
| Install | `npm ci --no-audit --no-fund` | **PASS** | Clean lockfile install (7 s) |
| Typecheck | `npm run typecheck` | **PASS** | `tsc --noEmit` + `tsconfig.node.json` clean |
| Production build | `npm run build` | **PASS** | Built `dist/` + `dist/THIRD-PARTY-LICENSES.txt` in 1.67 s; did not deploy |
| Unit & engine tests | `npm test` (Vitest) | **133/134 files, 2479/2481 tests PASS** | 2 failures in `src/engine/house.test.ts` (analyzed below) |
| Fork fixture generators | `node scripts/gen-fixtures.mjs`, `gen-shifted.mjs`, `gen-stress.mjs` | **PASS** | All synthetic fixtures generated cleanly into gitignored `fixtures/` |

### Analysis of `src/engine/house.test.ts` Failures on Linux
1. **Default 5 s timeout (`says nothing of a plan that was only printed anew`):** Runs 8 full PDF rasterize-and-diff passes in one test (~650 ms/pass = 5.6 s on this VM). Re-running with `--testTimeout=30000` passed cleanly (5,612 ms).
2. **Spurious pixel residuals (`says the same of all of them together, however it is printed`):** On this Ubuntu VM, the only installed Japanese fallback font is `NotoSerifCJK-Bold.ttc` (bold serif). Because `scripts/lib/pdf-writer.mjs` references unembedded CID font `HeiseiKakuGo-W5`, `@napi-rs/canvas` substitutes bold serif glyphs whose slightly wider/heavier raster footprints produce **2 spurious `region/unexplained` items** under print-setting perturbations (`scale`/`tall`/`wide`). This is a real environment-sensitivity finding documented in Section 4.

---

## 3. Synthetic Evaluation Results

### Methodology
- **Clean-room fixture generator:** `eval/gen-eval-fixtures.mjs` reuses `scripts/lib/pdf-writer.mjs` to create 10 synthetic AEC drawing-sheet pairs (`eval/fixtures/01-*.pdf` through `10-*.pdf`, 3.8–13.3 KB each) with explicit `PROJECT`, `SHEET TITLE`, `SHEET NO.`, `SCALE`, and `DATE` title blocks, structural grids (`A–E` / `1–4`), walls, dimensions, room labels, notes, and ruled schedules.
- **Reused fork fixtures:** `eval/run-eval.mjs` additionally evaluates 4 pairs produced by the fork's own generators (`scripts/gen-shifted.mjs`, `scripts/gen-fixtures.mjs`, `scripts/gen-stress.mjs`).
- **Headless runner:** `eval/run-eval.mjs` loads `src/core/pipeline.ts` and `src/engine/pdfjsExtractor.ts` headlessly via Vite's `ssrLoadModule`, patches `globalThis.fetch` to fail on any network attempt, runs `runPipeline` in `mode: 'fixed'` with a fixed clock, and scores expected changes **one-to-one** against reported `ChangeItem`s.

### Per-Case Scorecard (Run 1 & Run 2 Identical)

| Case ID | Scenario | Expected | Detected | Missed | False Positives | Page Pairing | Sheet Identity | Run 1 / Run 2 Time | Notes |
|---|---|---:|---:|---:|---:|---|---|---:|---|
| `01-moved-element` | Equipment pad (6 strokes) + `AHU-1` tag moved +44 mm Y | 2 | 2 | 0 | 0 | **OK** (`0→0`) | **OK** (`A-101→A-101`) | 1030 / 1089 ms | Reported `stroke/moved` with exact `shift: [0, -124.72]` pt + `text/moved`, localized to axes `3–4 / C–D`, near `STORAGE 104` |
| `02-deleted-element` | X-brace diagonals + `BRACE B-2` label deleted | 2 | 2 | 0 | 0 | **OK** (`0→0`) | **OK** (`S-101→S-101`) | 645 / 688 ms | Reported `stroke/removed` + `text/removed`, 0 unexplained pixels |
| `03-added-note` | Numbered note 5 added to `GENERAL NOTES` | 1 | 1 | 0 | 0 | **OK** (`0→0`) | **OK** (`A-102→A-102`) | 418 / 351 ms | Reported single `text/added` item for note 5 |
| `04-changed-table-qty` | `MEMBER SCHEDULE` cell `G2 × QTY`: `10 → 14` | 1 | 1 | 0 | 0 | **OK** (`0→0`) | **OK** (`S-201→S-201`) | 599 / 622 ms | Reported structured `table/changed` (`part: cell`, `caption: MEMBER SCHEDULE`, `row: [G2]`, `column: [QTY]`) |
| `05-renumbered-sheet` | 3-sheet set; page 2 renumbered `A-102 → A-103` | 1 | 1 | 0 | 0 | **OK** (`0→0, 1→1, 2→2`) | **OK** (`A-102→A-103`) | 1144 / 1222 ms | Correctly kept page pair `1→1`, read `old: A-102` / `new: A-103`, reported `text/changed` in title block (`near: SHEET NO`) |
| `06-inserted-page` | 3→4 sheets (`A-102` inserted; `A-201` dim `4200→4600`) | 2 | 2 | 0 | 0 | **OK** (`0→0, ∅→1, 1→2, 2→3`) | **OK** (all 4 sheets) | 1059 / 1070 ms | Reported `page/added` for `A-102` and `text/changed` `4200→4600` on shifted `A-201`; 0 FP on unchanged `A-101` & `A-301` |
| `07-shifted-sheet` | Whole-sheet translation `(+24.5, -14.25)` pt + 1 dim edit | 1 | 1 | 0 | 0 | **OK** (`0→0`) | **OK** (`S-102→S-102`) | 330 / 381 ms | Recovered exact `dx=24.5, dy=14.25` (23/23 text anchors); detected `4200→4800` with 0 FP |
| `08-rescaled-sheet` | Whole-sheet `0.94×` scale + shift + 1 dim edit | 1 | 1 | 0 | 0 | **OK** (`0→0`) | **OK** (`S-103→S-103`) | 322 / 457 ms | Recovered exact `scale=0.94` (23/23 text anchors); detected `4200→5100` with 0 FP |
| `09-unchanged-sheet` | Identical plan + `DOOR SCHEDULE` | 0 | 0 | 0 | 0 | **OK** (`0→0`) | **OK** (`A-101→A-101`) | 235 / 247 ms | 0 items, 0 differing pixels |
| `10-reordered-sheets` *(limit probe)* | Swapped order `[A-101, A-102, A-201]` → `[A-101, A-201, A-102]` | 0 | 0 | 0 | **2** | **WRONG** (`[0→0, 1→∅, 2→1, ∅→2]`) | **WRONG** (split `A-102`) | 454 / 513 ms | Order-preserving DP cannot pair crossed pages; reports `A-102` as removed + added |
| `reused-shifted` *(fork `gen-shifted.mjs`)* | Offset `(+30.37, -19.63)` pt + `910→1820` + gray fill | 2 | 2 | 0 | **1** | **OK** (`0→0`) | n/a (no title block) | 592 / 597 ms | Recovered exact shift; added gray fill overlaps grid line `X6`, emitting both `region/unexplained` (fill) and `stroke/removed` (occluded 20 pt segment of `X6`) |
| `reused-schedule-en` *(fork `gen-fixtures.mjs`)* | 6 mixed table edits (add col/row, edit cell, del row, move table, rev row) | 6 | 6 | 0 | 0 | **OK** (`0→0`) | n/a (no title block) | 564 / 597 ms | 6/6 exact semantic table diffs, 0 FP |
| `reused-scan` *(fork `gen-fixtures.mjs`)* | Raster-only scanned sheet with added stamp | 1 | 1 | 0 | 0 | **OK** (`0→0`) | n/a (raster-only) | 556 / 566 ms | Detected stamp as 1 `region/unexplained` (64,872 differing pixels) |
| `reused-stress` *(fork `gen-stress.mjs`)* | A1: 100k segs, 20k labels, 6k shifted dashes, white mask | benchmark | 454 items | — | — | **OK** (`0→0`) | n/a (no title block) | 67.7 / 66.0 s | 0 warnings; grouped 6k shifted dashes into 2 `stroke/changed` items; caught 232 masked labels + 116 removed / 99 added strokes; 33 unexplained px out of 16M |

### Aggregate Metrics
- **Core synthetic suite (cases `01`–`09`, all required change types):** **11/11 detected (100% recall), 0 missed, 0 false positives (100% precision), 9/9 page pairing correct, 9/9 sheet identity correct.**
- **Including reused fork scored suites (`reused-shifted`, `reused-schedule-en`, `reused-scan`):** **20/20 detected (100% recall), 0 missed, 1 double-report (`reused-shifted` fill occluding grid line `X6`).**
- **Including adversarial reorder probe (`10-reordered-sheets`):** exposes the monotonic pairing limitation (**2 false-positive page-level diffs**).
- **Repeatability (2 full consecutive runs):**
  - Run 1 normalized SHA-256: `3cca5472937fccb6a321669a6c2b43890ad5691087495b6c4b1618b0830deda5`
  - Run 2 normalized SHA-256: `3cca5472937fccb6a321669a6c2b43890ad5691087495b6c4b1618b0830deda5`
  - Blocked network `fetch` calls: **0** on both runs.

---

## 4. Known Limits & Risks

1. **Monotonic (order-preserving) page pairing within multi-page PDFs:** `src/core/pagePairing.ts` uses order-preserving dynamic programming (`alignRange`). Insertions and deletions pair accurately (`06-inserted-page`), and in-place sheet renumbering pairs accurately (`05-renumbered-sheet`), **but reordered sheets within a compiled multi-page PDF cannot cross** (`10-reordered-sheets`), causing false remove+add page pairs. *Mitigation:* If running as a challenger over compiled drawing sets, pre-split or pre-match sheets by extracted sheet number (or pass individual sheet PDFs through `orderOfFiles`), and only hand matched sheet pairs to `runPipeline`.
2. **Host font sensitivity in the pixel residual stage:** When PDFs reference unembedded fonts (common in older CAD exports and CJK plots), `pdfjs-dist` falls back to OS fonts during `@napi-rs/canvas` rasterization. As reproduced in `src/engine/house.test.ts` on Linux (`NotoSerifCJK-Bold.ttc`), fallback metric mismatches can produce spurious `region/unexplained` items under small scale/shift differences. *Mitigation:* Standardize container font packages (including clean sans-serif CJK/Latin metrics) and treat small `region/unexplained` items on unembedded-font sheets as lower confidence than vector/text/table items.
3. **Opaque fill occlusion double-reporting:** Adding an opaque shaded box over existing vector linework (`reused-shifted`) triggers both a `stroke/removed` item (hidden stroke segment) and a `region/unexplained` item (new fill). While geometrically true, downstream scoring/triage should coalesce overlapping `region/unexplained` + `stroke/removed` boxes.
4. **Compute time on ultra-dense A1 sheets:** Typical A3 drawings take 0.25–1.2 s/page, but a 100k-segment A1 stress sheet took ~66–68 s single-threaded in Node (`reused-stress`). *Mitigation:* Run per-sheet comparisons in a bounded worker pool with per-sheet timeouts.
5. **Degraded semantics on scanned/raster-only sheets:** On raster scans (`reused-scan`), vector, text, table, grid-axis, and title-block sheet-identity extraction are unavailable; output degrades to pixel-diff `region/unexplained` bounding boxes.
6. **Single-maintainer upstream & bundled AI dialog:** Upstream `chichoarea/PDF-diffcheck` is a young single-author repository. Any adoption should pin a reviewed commit and consume `src/core/pipeline.ts` headlessly (never exposing `public/ai.html` or `src/core/ai/`).

---

## 5. Recommended Trial Plan

1. **Integration boundary:** Wrap `runPipeline()` (`mode: 'fixed'`) + `createPdfjsExtractor()` in a headless Node worker with `src/core/ai/` and `public/ai.html` excluded and outbound network disabled at the container/sandbox layer.
2. **Sheet-level pre-pairing:** Use sheet-number matching upstream (or per-sheet pairing) to avoid the multi-page reorder limitation (`10-reordered-sheets`).
3. **Shadow-mode benchmark:** Run against a curated private validation set (outside this public fork) covering real Revit/AutoCAD vector exports, SHX stroked text, cloud-marked addenda, and scanned sheets, tracking precision/recall/latency against the primary comparator.
4. **Exit criteria to Adopt:** ≥95% recall on material text/table/vector revisions, manageable false-positive rate after font pinning and box coalescing, and acceptable p95 per-sheet runtime on real A1/ARCH D sets.

---

## 6. Reproducing This Evaluation

```bash
# 1. Install and verify the fork's own checks
npm ci --no-audit --no-fund
npm run typecheck
npm run build
npm test

# 2. (Optional) Regenerate clean-room synthetic fixtures
node eval/gen-eval-fixtures.mjs

# 3. Run the headless deterministic evaluation harness twice
node eval/run-eval.mjs --out /tmp/eval-run1.json
node eval/run-eval.mjs --out /tmp/eval-run2.json
# Verify identical deterministicSha256 and blockedFetchCalls === 0
```
