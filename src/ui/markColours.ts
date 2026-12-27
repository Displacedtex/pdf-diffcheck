import type { MarkColours } from '../viewer/pdfMarks';

/**
 * The colours the marks have on the page now, for the PDF: they are written
 * in one place, app.css, for each of the two sets (see palette.ts). The
 * stronger ones, of a selected item: on the page the rest of the drawing is
 * made paler, and in the PDF it is as black as it was.
 */
export function markColours(): MarkColours {
  const style = getComputedStyle(document.documentElement);
  const colour = (name: string) => style.getPropertyValue(`--${name}`).trim();
  return {
    wash: {
      added: colour('added-strong'),
      removed: colour('removed-strong'),
      changed: colour('changed-strong'),
      moved: colour('moved-strong'),
      unexplained: colour('unexplained-strong'),
    },
    line: { added: colour('added'), removed: colour('removed'), moved: colour('moved') },
  };
}
