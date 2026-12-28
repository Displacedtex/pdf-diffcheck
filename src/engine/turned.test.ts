import { OPS, PDFDateString, getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { describe, expect, it } from 'vitest';
import { housePair } from '../../scripts/lib/house-samples.mjs';
import { buildPdf } from '../../scripts/lib/pdf-writer.mjs';
import { runPipeline } from '../core/pipeline';
import type { Report } from '../core/report';
import { createPdfjsExtractor } from './pdfjsExtractor';

// A plan that was revised, and lies the other way in one of the files: the
// same is told of it as if it did not. Real PDFs through real pdf.js, in Node.

const dataDir = (name: string) =>
  decodeURIComponent(new URL(`../../node_modules/pdfjs-dist/${name}/`, import.meta.url).pathname);

const engine = createPdfjsExtractor({ getDocument: getDocument as never, OPS, PDFDateString }, () => ({
  params: { cMapUrl: dataDir('cmaps'), cMapPacked: true, standardFontDataUrl: dataDir('standard_fonts'), verbosity: 0 },
}));

type Page = Parameters<typeof buildPdf>[0][number];
const compare = (older: Page, newer: Page) =>
  runPipeline(
    { name: 'old.pdf', bytes: buildPdf([older]) },
    { name: 'new.pdf', bytes: buildPdf([newer]) },
    { engine, tool: { name: 'pdf-sabun', version: '0.0.0-test' }, now: () => new Date('2026-12-28T00:00:00Z'), mode: 'fixed' },
  );
/** What is told, and where, to the point. */
const told = ({ items }: Report) =>
  items.map(({ target, kind, count, oldValue, newValue, oldBox, newBox, where }) => {
    const at = [oldBox, newBox].map((box) => box && [box.x, box.y, box.width, box.height].map(Math.round));
    return JSON.stringify([target, kind, count, oldValue, newValue, at, where]);
  });

describe('a plan that lies the other way in one file', { timeout: 60_000 }, () => {
  const [older, newer] = [housePair().old[0]!, housePair().new[0]!];
  const straight = compare(older, newer);

  it.each([[0, 90], [0, 180], [0, 270], [90, 0], [90, 270]])('is told as if it did not: old by %i°, new by %i°', async (was, now) => {
    const report = await compare({ ...older, rotate: was }, { ...newer, rotate: now });
    const plain = await straight;
    expect(told(plain).length).toBeGreaterThan(10);
    expect(told(report)).toEqual(told(plain));
    // Both are upright, whichever lay on its side.
    const [page] = report.pages;
    expect(page!.turned).toEqual({ old: ((360 - was) % 360) / 90, new: ((360 - now) % 360) / 90 });
    expect([page!.oldSize, page!.newSize]).toEqual([plain.pages[0]!.oldSize, plain.pages[0]!.newSize]);
    expect(plain.pages[0]!.turned).toBeUndefined();
  });

  it('is left as it is where both lie on their side', async () => {
    const report = await compare({ ...older, rotate: 90 }, { ...newer, rotate: 90 });
    expect(report.pages[0]!.turned).toBeUndefined();
    expect(report.items).toHaveLength((await straight).items.length);
  });
});
