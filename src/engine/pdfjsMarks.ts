import type { getDocument } from 'pdfjs-dist';
import type { PdfMark } from '../core/engine';
import type { Point, Rect } from '../core/geometry';
import { toOpenError } from './openError';
import { facing } from './pdfjsFacing';

// Writes marks into a PDF as highlights, by what pdf.js has for its own
// editor. It adds them after the end of the file, and leaves every byte
// before that as it is.

type GetDocument = typeof getDocument;
type InitParameters = Exclude<Parameters<GetDocument>[0], string | URL | ArrayBuffer | ArrayBufferView>;

/** AnnotationEditorType.HIGHLIGHT, and what the keys of new annotations begin with (AnnotationEditorPrefix). */
const HIGHLIGHT = 9;
const NEW = 'pdfjs_internal_editor_';

const rgb = (color: string) => [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16));

/** `bytes` is taken over. `author`: who the marks are said to be by. Rejects with PdfOpenError where the file cannot be opened. */
export async function writeMarks(
  open: GetDocument,
  params: InitParameters,
  bytes: Uint8Array,
  marks: readonly PdfMark[],
  { author, date }: { author: string; date: Date },
): Promise<Uint8Array> {
  const task = open({ ...params, data: bytes });
  try {
    const doc = await task.promise.catch((error: unknown) => {
      throw toOpenError(error);
    });
    const byPage = new Map<number, PdfMark[]>();
    for (const mark of marks) byPage.set(mark.pageIndex, [...(byPage.get(mark.pageIndex) ?? []), mark]);
    let count = 0;
    for (const [pageIndex, ofPage] of byPage) {
      const page = await doc.getPage(pageIndex + 1);
      for (const { color, shapes, at, comment, turn } of ofPage) {
        const viewport = page.getViewport({ scale: 1, rotation: facing(page, turn) });
        const toFile = ({ x, y }: Point) => viewport.convertToPdfPoint(x, y) as [number, number];
        const outlines = shapes.map((shape) => shape.flatMap(toFile));
        // The corners in the order readers have them: along the top, then along the foot.
        const quadPoints = at.flatMap(({ x, y, width, height }: Rect) =>
          [
            { x, y },
            { x: x + width, y },
            { x, y: y + height },
            { x: x + width, y: y + height },
          ].flatMap(toFile),
        );
        const rect = [Infinity, Infinity, -Infinity, -Infinity];
        for (const points of [...outlines, quadPoints]) {
          for (let n = 0; n < points.length; n += 2) {
            rect[0] = Math.min(rect[0]!, points[n]!);
            rect[1] = Math.min(rect[1]!, points[n + 1]!);
            rect[2] = Math.max(rect[2]!, points[n]!);
            rect[3] = Math.max(rect[3]!, points[n + 1]!);
          }
        }
        doc.annotationStorage.setValue(`${NEW}${count++}`, {
          annotationType: HIGHLIGHT,
          pageIndex,
          color: rgb(color),
          opacity: 1,
          rect,
          rotation: 0,
          quadPoints,
          outlines,
          user: author,
          date,
          ...(comment === null ? {} : { popup: { contents: comment, rect: [rect[2]!, rect[3]! - 80, rect[2]! + 200, rect[3]!] } }),
        });
      }
      page.cleanup();
    }
    return await doc.saveDocument();
  } finally {
    await task.destroy();
  }
}
