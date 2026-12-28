import type { PDFPageProxy } from 'pdfjs-dist';
import type { Quarters } from '../core/turn';

/** The rotation to ask pdf.js for: what the file has the page turned by, and `turn` on top of it. */
export const facing = ({ rotate }: Pick<PDFPageProxy, 'rotate'>, turn: Quarters = 0) => (rotate + turn * 90) % 360;
