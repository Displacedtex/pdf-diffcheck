// Generates clean-room synthetic AEC drawing-sheet PDF pairs for evaluating
// PDF-diffcheck's deterministic comparison pipeline.
//
// Reuses the fork's own PDF writer (scripts/lib/pdf-writer.mjs) and uses only
// fictional project names and synthetic geometry.
//
// Usage: node eval/gen-eval-fixtures.mjs

import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { A3, Content, MM, buildPdf } from '../scripts/lib/pdf-writer.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT_DIR = join(HERE, 'fixtures');

/**
 * Draws a standard A3 landscape sheet border and title block with explicit
 * SHEET NO. and SHEET TITLE cells so sheet identity detection can be tested.
 *
 * @param {Content} c
 * @param {{
 *   project: string,
 *   sheetNo: string,
 *   sheetTitle: string,
 *   scale?: string,
 *   rev?: string,
 *   date?: string,
 *   dx?: number,
 *   dy?: number,
 *   s?: number,
 * }} opts
 */
function drawTitleBlock(c, {
  project,
  sheetNo,
  sheetTitle,
  scale = '1:100',
  rev = 'REV A',
  date = '2026-06-15',
  dx = 0,
  dy = 0,
  s = 1,
}) {
  const tx = (x) => dx + x * s;
  const ty = (y) => dy + y * s;
  const ts = (v) => v * s;
  const { width: W, height: H } = A3;
  const margin = 10 * MM;

  // Outer sheet frame
  c.lineWidth(1.4 * s).rect(tx(margin), ty(margin), ts(W - 2 * margin), ts(H - 2 * margin));

  // Title block in bottom-right corner
  const tb = { x: W - margin - 170 * MM, y: margin, w: 170 * MM, h: 36 * MM };
  c.lineWidth(0.7 * s).rect(tx(tb.x), ty(tb.y), ts(tb.w), ts(tb.h));
  // Horizontal divider separating top row (project / rev) and bottom row (title / sheet no)
  c.line(tx(tb.x), ty(tb.y + 18 * MM), tx(tb.x + tb.w), ty(tb.y + 18 * MM));
  // Vertical dividers
  c.line(tx(tb.x + 115 * MM), ty(tb.y), tx(tb.x + 115 * MM), ty(tb.y + tb.h));
  c.line(tx(tb.x + 142 * MM), ty(tb.y + 18 * MM), tx(tb.x + 142 * MM), ty(tb.y + tb.h));

  // Top-left cell: PROJECT
  c.text(tx(tb.x + 3 * MM), ty(tb.y + 30.5 * MM), ts(6), 'PROJECT');
  c.text(tx(tb.x + 3 * MM), ty(tb.y + 22 * MM), ts(10), project);

  // Top-mid cell: SCALE / DATE
  c.text(tx(tb.x + 118 * MM), ty(tb.y + 30.5 * MM), ts(6), 'SCALE');
  c.text(tx(tb.x + 118 * MM), ty(tb.y + 22 * MM), ts(8), scale);

  // Top-right cell: REV / DATE
  c.text(tx(tb.x + 145 * MM), ty(tb.y + 30.5 * MM), ts(6), 'DATE');
  c.text(tx(tb.x + 145 * MM), ty(tb.y + 22 * MM), ts(7), `${date} ${rev}`);

  // Bottom-left cell: SHEET TITLE
  c.text(tx(tb.x + 3 * MM), ty(tb.y + 12.5 * MM), ts(6), 'SHEET TITLE');
  c.text(tx(tb.x + 3 * MM), ty(tb.y + 4 * MM), ts(11), sheetTitle);

  // Bottom-right cell: SHEET NO.
  c.text(tx(tb.x + 118 * MM), ty(tb.y + 12.5 * MM), ts(6), 'SHEET NO.');
  c.text(tx(tb.x + 118 * MM), ty(tb.y + 4 * MM), ts(12), sheetNo);
}

/**
 * Draws a reusable structural grid (cols A..E, rows 1..4) and perimeter walls.
 *
 * @param {Content} c
 * @param {{
 *   dx?: number,
 *   dy?: number,
 *   s?: number,
 *   dimOverride?: Record<number, string>,
 *   colLabels?: string[],
 *   rowLabels?: string[],
 * }} [opts]
 */
function drawBasePlan(c, {
  dx = 0,
  dy = 0,
  s = 1,
  dimOverride = {},
  colLabels = ['A', 'B', 'C', 'D', 'E'],
  rowLabels = ['1', '2', '3', '4'],
} = {}) {
  const tx = (x) => dx + x * s;
  const ty = (y) => dy + y * s;
  const ts = (v) => v * s;

  const origin = { x: 48 * MM, y: 78 * MM };
  const bayX = 42 * MM;
  const bayY = 44 * MM;
  const cols = colLabels.length - 1;
  const rows = rowLabels.length - 1;
  const gridW = cols * bayX;
  const gridH = rows * bayY;

  // Grid lines (dash-dot)
  c.lineWidth(0.2 * s).dash([6 * s, 2 * s, 1 * s, 2 * s]);
  for (let i = 0; i <= cols; i++) {
    const x = origin.x + i * bayX;
    c.line(tx(x), ty(origin.y - 10 * MM), tx(x), ty(origin.y + gridH + 10 * MM));
  }
  for (let j = 0; j <= rows; j++) {
    const y = origin.y + j * bayY;
    c.line(tx(origin.x - 10 * MM), ty(y), tx(origin.x + gridW + 10 * MM), ty(y));
  }
  c.dash([]);

  // Grid labels
  for (let i = 0; i <= cols; i++) {
    const x = origin.x + i * bayX;
    c.text(tx(x - 2 * MM), ty(origin.y + gridH + 13 * MM), ts(8), colLabels[i]);
  }
  for (let j = 0; j <= rows; j++) {
    const y = origin.y + j * bayY;
    c.text(tx(origin.x - 16 * MM), ty(y - 1.5 * MM), ts(8), rowLabels[j]);
  }

  // Outer perimeter double-line walls
  const wt = 1.6 * MM;
  c.lineWidth(0.55 * s);
  c.rect(tx(origin.x), ty(origin.y), ts(gridW), ts(gridH));
  c.rect(tx(origin.x + wt), ty(origin.y + wt), ts(gridW - 2 * wt), ts(gridH - 2 * wt));

  // Interior corridor & room partitions
  const midX = origin.x + 2 * bayX;
  const midY = origin.y + 1 * bayY;
  c.line(tx(midX), ty(origin.y), tx(midX), ty(origin.y + gridH));
  c.line(tx(origin.x), ty(midY), tx(origin.x + gridW), ty(midY));

  // Room labels
  c.text(tx(origin.x + 12 * MM), ty(origin.y + 18 * MM), ts(8), 'LOBBY 101');
  c.text(tx(origin.x + 2 * bayX + 12 * MM), ty(origin.y + 18 * MM), ts(8), 'OFFICE 102');
  c.text(tx(origin.x + 12 * MM), ty(origin.y + 2 * bayY + 12 * MM), ts(8), 'MEETING 103');
  c.text(tx(origin.x + 2 * bayX + 12 * MM), ty(origin.y + 2 * bayY + 12 * MM), ts(8), 'STORAGE 104');

  // Bottom dimension string
  const dimY = origin.y - 16 * MM;
  c.lineWidth(0.2 * s);
  c.line(tx(origin.x), ty(dimY), tx(origin.x + gridW), ty(dimY));
  for (let i = 0; i <= cols; i++) {
    const x = origin.x + i * bayX;
    c.line(tx(x), ty(dimY - 1.8 * MM), tx(x), ty(dimY + 1.8 * MM));
    if (i < cols) {
      const val = dimOverride[i] ?? '4200';
      c.text(tx(x + bayX / 2 - 5 * MM), ty(dimY + 1.5 * MM), ts(7), val);
    }
  }

  return { origin, bayX, bayY, gridW, gridH, tx, ty, ts };
}

/**
 * Draws a ruled table with caption above it. `y` is its top edge.
 *
 * @param {Content} c
 * @param {{ x: number, y: number, title: string, widths: number[], rows: string[][] }} table
 */
function drawTable(c, { x, y, title, widths, rows }) {
  const rowH = 7.5 * MM;
  const edges = widths.reduce((acc, w) => [...acc, acc.at(-1) + w * MM], [x]);
  c.text(x, y + 2.5 * MM, 9, title);
  c.lineWidth(0.4);
  for (let r = 0; r <= rows.length; r++) {
    c.line(x, y - r * rowH, edges.at(-1), y - r * rowH);
  }
  for (const ex of edges) {
    c.line(ex, y, ex, y - rows.length * rowH);
  }
  rows.forEach((row, r) => {
    row.forEach((cell, col) => {
      c.text(edges[col] + 2 * MM, y - (r + 1) * rowH + 2.3 * MM, 7.5, cell);
    });
  });
}

// ============================================================================
// Case 01: Moved element (geometric mechanical pad + diagonal X moved to new bay)
// ============================================================================
function case01MovedElement() {
  const make = (moved) => {
    const c = new Content();
    drawTitleBlock(c, {
      project: 'OAKRIDGE CIVIC ANNEX',
      sheetNo: 'A-101',
      sheetTitle: 'FIRST FLOOR PLAN',
    });
    const { origin, bayX, bayY } = drawBasePlan(c);
    // Equipment pad with cross lines + tag: moves from bay (C-D, 2-3) to bay (C-D, 3-4)
    const padX = origin.x + 2 * bayX + 10 * MM;
    const padY = origin.y + (moved ? 2 : 1) * bayY + 12 * MM;
    const padW = 18 * MM;
    const padH = 12 * MM;
    c.lineWidth(0.45);
    c.rect(padX, padY, padW, padH);
    c.line(padX, padY, padX + padW, padY + padH);
    c.line(padX, padY + padH, padX + padW, padY);
    c.text(padX + 2 * MM, padY - 4 * MM, 6.5, 'AHU-1');
    return { ...A3, content: c };
  };
  return {
    id: '01-moved-element',
    title: 'Moved element (equipment pad + tag relocated across bay)',
    oldPages: [make(false)],
    newPages: [make(true)],
    expectedPairs: [[0, 0]],
    expectedSheets: [{ old: 'A-101', new: 'A-101' }],
    expectedChanges: [
      { id: 'moved-pad-geometry', description: 'AHU-1 equipment pad vector assembly moved (+44mm Y)', target: 'stroke', acceptableKinds: ['moved', 'changed', 'removed', 'added'] },
      { id: 'moved-pad-label', description: 'AHU-1 text label moved with pad', target: 'text', acceptableKinds: ['moved'], matchText: 'AHU-1' },
    ],
  };
}

// ============================================================================
// Case 02: Deleted element (diagonal brace + label removed)
// ============================================================================
function case02DeletedElement() {
  const make = (deleted) => {
    const c = new Content();
    drawTitleBlock(c, {
      project: 'OAKRIDGE CIVIC ANNEX',
      sheetNo: 'S-101',
      sheetTitle: 'ROOF FRAMING PLAN',
    });
    const { origin, bayX, bayY } = drawBasePlan(c);
    // Keep one brace in bay (A-B, 1-2) on both revisions
    const b1x = origin.x;
    const b1y = origin.y;
    c.lineWidth(0.35);
    c.line(b1x, b1y, b1x + bayX, b1y + bayY);
    c.line(b1x, b1y + bayY, b1x + bayX, b1y);
    c.text(b1x + 12 * MM, b1y + 6 * MM, 6.5, 'BRACE B-1');

    // Second brace in bay (D-E, 3-4) deleted in new revision
    if (!deleted) {
      const b2x = origin.x + 3 * bayX;
      const b2y = origin.y + 2 * bayY;
      c.line(b2x, b2y, b2x + bayX, b2y + bayY);
      c.line(b2x, b2y + bayY, b2x + bayX, b2y);
      c.text(b2x + 12 * MM, b2y + 6 * MM, 6.5, 'BRACE B-2');
    }
    return { ...A3, content: c };
  };
  return {
    id: '02-deleted-element',
    title: 'Deleted element (structural X-brace B-2 removed)',
    oldPages: [make(false)],
    newPages: [make(true)],
    expectedPairs: [[0, 0]],
    expectedSheets: [{ old: 'S-101', new: 'S-101' }],
    expectedChanges: [
      { id: 'deleted-brace-geometry', description: 'X-brace diagonal strokes removed in bay D-E / 3-4', target: 'stroke', acceptableKinds: ['removed'] },
      { id: 'deleted-brace-label', description: 'BRACE B-2 label removed', target: 'text', acceptableKinds: ['removed'], matchText: 'BRACE B-2' },
    ],
  };
}

// ============================================================================
// Case 03: Added note (new numbered note appended to GENERAL NOTES)
// ============================================================================
function case03AddedNote() {
  const make = (added) => {
    const c = new Content();
    drawTitleBlock(c, {
      project: 'OAKRIDGE CIVIC ANNEX',
      sheetNo: 'A-102',
      sheetTitle: 'SECOND FLOOR PLAN',
    });
    drawBasePlan(c);

    const nx = 246 * MM;
    let ny = 262 * MM;
    c.text(nx, ny, 9.5, 'GENERAL NOTES');
    c.lineWidth(0.4).line(nx, ny - 2 * MM, nx + 145 * MM, ny - 2 * MM);
    ny -= 10 * MM;
    const notes = [
      '1. ALL DIMENSIONS ARE IN MILLIMETRES UNLESS NOTED OTHERWISE.',
      '2. VERIFY ALL EXISTING FIELD CONDITIONS PRIOR TO FABRICATION.',
      '3. PROVIDE ACOUSTIC SEALANT AT TOP AND BOTTOM OF PARTITIONS.',
      '4. COORDINATE MECHANICAL PENETRATIONS WITH STRUCTURAL DRAWINGS.',
      ...(added ? ['5. CORRIDOR WALLS SHALL BE 1-HR FIRE RATED PER IBC 708.'] : []),
    ];
    for (const line of notes) {
      c.text(nx, ny, 7.5, line);
      ny -= 9 * MM;
    }
    return { ...A3, content: c };
  };
  return {
    id: '03-added-note',
    title: 'Added note (new numbered general note item 5)',
    oldPages: [make(false)],
    newPages: [make(true)],
    expectedPairs: [[0, 0]],
    expectedSheets: [{ old: 'A-102', new: 'A-102' }],
    expectedChanges: [
      { id: 'added-note-5', description: 'Note 5 added under GENERAL NOTES', target: 'text', acceptableKinds: ['added'], matchText: 'CORRIDOR WALLS' },
    ],
  };
}

// ============================================================================
// Case 04: Changed table quantity (isolated single cell quantity change in schedule)
// ============================================================================
function case04ChangedTableQty() {
  const make = (changed) => {
    const c = new Content();
    drawTitleBlock(c, {
      project: 'OAKRIDGE CIVIC ANNEX',
      sheetNo: 'S-201',
      sheetTitle: 'STRUCTURAL MEMBER SCHEDULE',
    });
    drawBasePlan(c);
    drawTable(c, {
      x: 245 * MM,
      y: 268 * MM,
      title: 'MEMBER SCHEDULE',
      widths: [18, 28, 48, 18],
      rows: [
        ['MARK', 'MEMBER', 'SECTION', 'QTY'],
        ['C1', 'Column', 'W310x97', '12'],
        ['C2', 'Column', 'W250x73', '8'],
        ['G1', 'Girder', 'W410x60', '16'],
        ['G2', 'Girder', 'W360x44', changed ? '14' : '10'],
        ['B1', 'Beam', 'W200x36', '24'],
        ['V1', 'Brace', 'L76x76x8', '6'],
      ],
    });
    return { ...A3, content: c };
  };
  return {
    id: '04-changed-table-qty',
    title: 'Changed table quantity (MEMBER SCHEDULE row G2 QTY 10 -> 14)',
    oldPages: [make(false)],
    newPages: [make(true)],
    expectedPairs: [[0, 0]],
    expectedSheets: [{ old: 'S-201', new: 'S-201' }],
    expectedChanges: [
      { id: 'table-qty-g2', description: 'MEMBER SCHEDULE [G2] x [QTY]: 10 -> 14', target: 'table', acceptableKinds: ['changed'], matchOld: '10', matchNew: '14' },
    ],
  };
}

// ============================================================================
// Case 05: Renumbered sheet (3-sheet set, sheet 2 renumbered A-102 -> A-103)
// ============================================================================
function makeMultiSheet(project, sheetNo, sheetTitle, { tag, dim0 = '4200', extraBox = null }) {
  const c = new Content();
  drawTitleBlock(c, { project, sheetNo, sheetTitle });
  const { origin, bayX, bayY } = drawBasePlan(c, { dimOverride: { 0: dim0 } });
  // Sheet-specific content so each sheet has a distinct signature
  c.text(248 * MM, 260 * MM, 9.5, `${sheetTitle} NOTES`);
  c.text(248 * MM, 248 * MM, 7.5, `SCOPE TAG: ${tag}`);
  c.text(248 * MM, 238 * MM, 7.5, `PRIMARY REFERENCE: ${sheetTitle}`);
  c.text(248 * MM, 228 * MM, 7.5, `DESIGN BASIS: ${tag} TYPICAL ASSEMBLY`);
  if (extraBox) {
    c.lineWidth(0.4).rect(origin.x + extraBox.x * bayX, origin.y + extraBox.y * bayY, 20 * MM, 14 * MM);
  }
  return { ...A3, content: c };
}

function case05RenumberedSheet() {
  const project = 'MAPLE CREEK PAVILION';
  const s1 = makeMultiSheet(project, 'A-101', 'FIRST FLOOR PLAN', { tag: 'LEVEL-01-FLOOR', extraBox: { x: 0.2, y: 0.2 } });
  const s2Old = makeMultiSheet(project, 'A-102', 'SECOND FLOOR PLAN', { tag: 'LEVEL-02-FLOOR', extraBox: { x: 1.2, y: 1.2 } });
  const s2New = makeMultiSheet(project, 'A-103', 'SECOND FLOOR PLAN', { tag: 'LEVEL-02-FLOOR', extraBox: { x: 1.2, y: 1.2 } });
  const s3 = makeMultiSheet(project, 'A-201', 'EXTERIOR ELEVATIONS', { tag: 'ELEV-NORTH-SOUTH', extraBox: { x: 2.2, y: 0.4 } });

  return {
    id: '05-renumbered-sheet',
    title: 'Renumbered sheet (3-sheet set; page 2 renumbered A-102 -> A-103)',
    oldPages: [s1, s2Old, s3],
    newPages: [s1, s2New, s3],
    expectedPairs: [[0, 0], [1, 1], [2, 2]],
    expectedSheets: [
      { old: 'A-101', new: 'A-101' },
      { old: 'A-102', new: 'A-103' },
      { old: 'A-201', new: 'A-201' },
    ],
    expectedChanges: [
      { id: 'renumbered-a102-a103', description: 'Title block SHEET NO. changed A-102 -> A-103 on page 2', page: 1, target: 'text', acceptableKinds: ['changed'], matchOld: 'A-102', matchNew: 'A-103' },
    ],
  };
}

// ============================================================================
// Case 06: Inserted page (3-sheet old -> 4-sheet new, A-102 inserted + real edit on A-201)
// ============================================================================
function case06InsertedPage() {
  const project = 'MAPLE CREEK PAVILION';
  const s1 = makeMultiSheet(project, 'A-101', 'FIRST FLOOR PLAN', { tag: 'LEVEL-01-FLOOR', extraBox: { x: 0.2, y: 0.2 } });
  const sInserted = makeMultiSheet(project, 'A-102', 'ENLARGED STAIR PLANS', { tag: 'STAIR-CORE-WEST', extraBox: { x: 0.5, y: 1.5 } });
  const s2Old = makeMultiSheet(project, 'A-201', 'EXTERIOR ELEVATIONS', { tag: 'ELEV-NORTH-SOUTH', dim0: '4200', extraBox: { x: 2.2, y: 0.4 } });
  const s2New = makeMultiSheet(project, 'A-201', 'EXTERIOR ELEVATIONS', { tag: 'ELEV-NORTH-SOUTH', dim0: '4600', extraBox: { x: 2.2, y: 0.4 } });
  const s3 = makeMultiSheet(project, 'A-301', 'BUILDING SECTIONS', { tag: 'SECTION-AA-BB', extraBox: { x: 1.4, y: 2.1 } });

  return {
    id: '06-inserted-page',
    title: 'Inserted page (A-102 inserted between A-101 and A-201; A-201 dim edited)',
    oldPages: [s1, s2Old, s3],
    newPages: [s1, sInserted, s2New, s3],
    expectedPairs: [[0, 0], [null, 1], [1, 2], [2, 3]],
    expectedSheets: [
      { old: 'A-101', new: 'A-101' },
      { old: null, new: 'A-102' },
      { old: 'A-201', new: 'A-201' },
      { old: 'A-301', new: 'A-301' },
    ],
    expectedChanges: [
      { id: 'inserted-page-a102', description: 'New page A-102 reported as added page', page: 1, target: 'page', acceptableKinds: ['added'] },
      { id: 'post-insert-dim-change', description: 'Dimension 4200 -> 4600 detected on shifted A-201', page: 2, target: 'text', acceptableKinds: ['changed'], matchOld: '4200', matchNew: '4600' },
    ],
  };
}

// ============================================================================
// Case 07: Shifted sheet (whole sheet translated +24.5pt X, -14.25pt Y, 1 dim change)
// ============================================================================
function case07ShiftedSheet() {
  const make = (shifted) => {
    const c = new Content();
    const transform = shifted ? { dx: 24.5, dy: -14.25, s: 1 } : { dx: 0, dy: 0, s: 1 };
    drawTitleBlock(c, {
      project: 'CEDAR RIDGE WORKSHOP',
      sheetNo: 'S-102',
      sheetTitle: 'FOUNDATION PLAN',
      ...transform,
    });
    drawBasePlan(c, {
      ...transform,
      dimOverride: shifted ? { 1: '4800' } : {},
    });
    return { ...A3, content: c };
  };
  return {
    id: '07-shifted-sheet',
    title: 'Shifted sheet (whole-sheet offset +24.5pt, -14.25pt + 1 dim change)',
    oldPages: [make(false)],
    newPages: [make(true)],
    expectedPairs: [[0, 0]],
    expectedSheets: [{ old: 'S-102', new: 'S-102' }],
    expectedChanges: [
      { id: 'shifted-dim-change', description: 'Dimension 4200 -> 4800 detected after translation registration', target: 'text', acceptableKinds: ['changed'], matchOld: '4200', matchNew: '4800' },
    ],
  };
}

// ============================================================================
// Case 08: Rescaled sheet (whole sheet scaled 0.94x + offset +18pt/+12pt, 1 dim change)
// ============================================================================
function case08RescaledSheet() {
  const make = (rescaled) => {
    const c = new Content();
    const transform = rescaled ? { dx: 18, dy: 12, s: 0.94 } : { dx: 0, dy: 0, s: 1 };
    drawTitleBlock(c, {
      project: 'CEDAR RIDGE WORKSHOP',
      sheetNo: 'S-103',
      sheetTitle: 'SLAB EDGE PLAN',
      ...transform,
    });
    drawBasePlan(c, {
      ...transform,
      dimOverride: rescaled ? { 2: '5100' } : {},
    });
    return { ...A3, content: c };
  };
  return {
    id: '08-rescaled-sheet',
    title: 'Rescaled sheet (whole-sheet 0.94x scale + shift + 1 dim change)',
    oldPages: [make(false)],
    newPages: [make(true)],
    expectedPairs: [[0, 0]],
    expectedSheets: [{ old: 'S-103', new: 'S-103' }],
    expectedChanges: [
      { id: 'rescaled-dim-change', description: 'Dimension 4200 -> 5100 detected after scale+shift registration', target: 'text', acceptableKinds: ['changed'], matchOld: '4200', matchNew: '5100' },
    ],
  };
}

// ============================================================================
// Case 09: Unchanged sheet (identical old/new sheet, expect 0 changes)
// ============================================================================
function case09UnchangedSheet() {
  const make = () => {
    const c = new Content();
    drawTitleBlock(c, {
      project: 'OAKRIDGE CIVIC ANNEX',
      sheetNo: 'A-101',
      sheetTitle: 'FIRST FLOOR PLAN',
    });
    drawBasePlan(c);
    drawTable(c, {
      x: 245 * MM,
      y: 268 * MM,
      title: 'DOOR SCHEDULE',
      widths: [18, 28, 36, 20],
      rows: [
        ['MARK', 'TYPE', 'SIZE', 'RATING'],
        ['D101', 'ALUM', '915x2135', 'NONE'],
        ['D102', 'HM', '915x2135', '60 MIN'],
        ['D103', 'WOOD', '865x2135', '20 MIN'],
      ],
    });
    return { ...A3, content: c };
  };
  return {
    id: '09-unchanged-sheet',
    title: 'Unchanged sheet (identical drawing + schedule, expect zero diffs)',
    oldPages: [make()],
    newPages: [make()],
    expectedPairs: [[0, 0]],
    expectedSheets: [{ old: 'A-101', new: 'A-101' }],
    expectedChanges: [],
  };
}

// ============================================================================
// Case 10: Reordered sheets (probe order-preserving pairing limit)
// ============================================================================
function case10ReorderedSheets() {
  const project = 'MAPLE CREEK PAVILION';
  const s1 = makeMultiSheet(project, 'A-101', 'FIRST FLOOR PLAN', { tag: 'LEVEL-01-FLOOR', extraBox: { x: 0.2, y: 0.2 } });
  const s2 = makeMultiSheet(project, 'A-102', 'SECOND FLOOR PLAN', { tag: 'LEVEL-02-FLOOR', extraBox: { x: 1.2, y: 1.2 } });
  const s3 = makeMultiSheet(project, 'A-201', 'EXTERIOR ELEVATIONS', { tag: 'ELEV-NORTH-SOUTH', extraBox: { x: 2.2, y: 0.4 } });

  return {
    id: '10-reordered-sheets',
    title: 'Reordered sheets (limit probe: A-101, A-102, A-201 -> A-101, A-201, A-102)',
    oldPages: [s1, s2, s3],
    newPages: [s1, s3, s2],
    // Ideal content-based pairing would pair all 3 sheets with 0 changes;
    // order-preserving DP cannot cross (1->2 and 2->1) simultaneously.
    expectedPairs: [[0, 0], [1, 2], [2, 1]],
    expectedSheets: [
      { old: 'A-101', new: 'A-101' },
      { old: 'A-102', new: 'A-102' },
      { old: 'A-201', new: 'A-201' },
    ],
    expectedChanges: [],
  };
}

const CASES = [
  case01MovedElement(),
  case02DeletedElement(),
  case03AddedNote(),
  case04ChangedTableQty(),
  case05RenumberedSheet(),
  case06InsertedPage(),
  case07ShiftedSheet(),
  case08RescaledSheet(),
  case09UnchangedSheet(),
  case10ReorderedSheets(),
];

await mkdir(OUT_DIR, { recursive: true });
const manifest = [];
for (const entry of CASES) {
  const oldFile = `${entry.id}-old.pdf`;
  const newFile = `${entry.id}-new.pdf`;
  const oldBytes = buildPdf(entry.oldPages);
  const newBytes = buildPdf(entry.newPages);
  await writeFile(join(OUT_DIR, oldFile), oldBytes);
  await writeFile(join(OUT_DIR, newFile), newBytes);
  manifest.push({
    id: entry.id,
    title: entry.title,
    oldFile,
    newFile,
    oldBytes: oldBytes.length,
    newBytes: newBytes.length,
    expectedPairs: entry.expectedPairs,
    expectedSheets: entry.expectedSheets,
    expectedChanges: entry.expectedChanges,
  });
  console.log(`eval/fixtures/${oldFile} (${oldBytes.length} B) vs ${newFile} (${newBytes.length} B)`);
}

await writeFile(join(OUT_DIR, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`Wrote eval/fixtures/manifest.json (${manifest.length} cases)`);
