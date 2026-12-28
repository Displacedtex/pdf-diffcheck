import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { describe, expect, it } from 'vitest';
import { A3, buildPdf, Content } from '../../scripts/lib/pdf-writer.mjs';
import { PdfOpenError, type PdfMark } from '../core/engine';
import { writeMarks } from './pdfjsMarks';

const dataDir = (name: string) =>
  decodeURIComponent(new URL(`../../node_modules/pdfjs-dist/${name}/`, import.meta.url).pathname);
const params = { cMapUrl: dataDir('cmaps'), cMapPacked: true, standardFontDataUrl: dataDir('standard_fonts'), verbosity: 0 };
const by = { author: 'PDF差分', date: new Date('2026-12-28T00:00:00Z') };

const page = (rotate = 0) => ({ width: A3.width, height: A3.height, rotate, content: new Content().text(100, 700, 12, '筋かい') });
const mark = (over: Partial<PdfMark> = {}): PdfMark => ({
  pageIndex: 0,
  color: '#ffd03d',
  shapes: [[{ x: 100, y: 50 }, { x: 160, y: 50 }, { x: 160, y: 70 }, { x: 100, y: 70 }]],
  at: [{ x: 100, y: 50, width: 60, height: 20 }],
  comment: '#1 2,275 → 2,730\nメモ：確認',
  ...over,
});

const write = (pdf: Uint8Array, marks: PdfMark[]) => writeMarks(getDocument as never, params, pdf.slice(), marks, by);
async function annotationsOf(pdf: Uint8Array, pageIndex = 0) {
  const doc = await getDocument({ ...params, data: pdf.slice() }).promise;
  try {
    const page = await doc.getPage(pageIndex + 1);
    const viewport = page.getViewport({ scale: 1 });
    return (await page.getAnnotations())
      .filter(({ subtype }) => subtype === 'Highlight')
      .map(({ rect, contentsObj, color, titleObj }) => ({
        at: [...viewport.convertToViewportPoint(rect[0], rect[1]), ...viewport.convertToViewportPoint(rect[2], rect[3])].map(Math.round),
        says: contentsObj.str,
        color: [...color],
        by: titleObj.str,
      }));
  } finally {
    await doc.loadingTask.destroy();
  }
}

describe('writeMarks', () => {
  it('adds highlights with what they say after the file, which stays as it is', async () => {
    const pdf = buildPdf([page(), page()]);
    const out = await write(pdf, [mark(), mark({ pageIndex: 1, comment: null })]);
    expect(out.slice(0, pdf.length)).toEqual(new Uint8Array(pdf));
    expect(await annotationsOf(out)).toEqual([
      { at: [100, 70, 160, 50], says: '#1 2,275 → 2,730\nメモ：確認', color: [255, 208, 61], by: 'PDF差分' },
    ]);
    expect(await annotationsOf(out, 1)).toMatchObject([{ says: '' }]);
  });

  it('finds the place on a page that is turned', async () => {
    const out = await write(buildPdf([page(90)]), [mark()]);
    const [found] = await annotationsOf(out);
    const [ax, ay, bx, by] = found!.at as [number, number, number, number];
    expect([Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by)]).toEqual([100, 50, 160, 70]);
  });

  it('finds the place on a page that was turned to be compared, and leaves the page as it lies', async () => {
    const out = await write(buildPdf([page()]), [mark({ turn: 1 })]);
    const [found] = await annotationsOf(out);
    const [ax, ay, bx, by] = found!.at as [number, number, number, number];
    // 100…160 across and 50…70 down, on the page turned a quarter clockwise.
    expect([Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by)]).toEqual([50, Math.round(A3.height - 160), 70, Math.round(A3.height - 100)]);
  });

  it('marks a file that is protected against changes', async () => {
    const out = await write(buildPdf([page()], { ownerPassword: 'owner' }), [mark()]);
    expect(await annotationsOf(out)).toMatchObject([{ says: '#1 2,275 → 2,730\nメモ：確認' }]);
  });

  it('says so of a file that cannot be opened', async () => {
    const error = await write(new Uint8Array([1, 2, 3]), [mark()]).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(PdfOpenError);
  });
});
