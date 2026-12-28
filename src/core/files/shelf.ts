import type { ExtractionDocument, FileDates, PageSize, PdfDocument } from '../engine';
import { placeOf } from './place';

// Several files as one document: its pages are theirs, one file after the
// other. A document that is open takes a worker or two and what it has read;
// of dozens, only the last few used are kept open.

interface Closable {
  close(): Promise<void>;
}

/** Documents that are opened when they are needed; `keep`: how many may stay open. */
export class Shelf<TDoc extends Closable> {
  readonly #open: readonly (() => Promise<TDoc>)[];
  readonly #keep: number;
  /** Those open or being opened, the one used last at the end. */
  readonly #out = new Map<number, { doc: Promise<TDoc>; uses: number }>();
  #closed = false;

  constructor(open: readonly (() => Promise<TDoc>)[], keep: number) {
    this.#open = open;
    this.#keep = keep;
  }

  /** Does something with one of them. It stays open until that is done. */
  async use<T>(index: number, work: (doc: TDoc) => T | Promise<T>): Promise<T> {
    if (this.#closed) throw new Error('The files were closed');
    const own = this.#out.get(index) ?? { doc: this.#open[index]!(), uses: 0 };
    this.#out.delete(index);
    this.#out.set(index, own);
    own.uses++;
    try {
      return await work(await own.doc);
    } catch (error) {
      // One that could not be opened is tried again the next time.
      if (await own.doc.then(() => false, () => true)) this.#out.delete(index);
      throw error;
    } finally {
      own.uses--;
      this.#tidy();
    }
  }

  /** Opens one that is likely to be asked for next. */
  warm(index: number): void {
    if (this.#closed || !this.#open[index] || this.#out.has(index)) return;
    void this.use(index, () => undefined).catch(() => undefined);
  }

  /** Does something with one of them if it is open. */
  ifOpen(index: number, work: (doc: TDoc) => void): void {
    void this.#out.get(index)?.doc.then(work, () => undefined);
  }

  #tidy(): void {
    for (const [index, { doc, uses }] of this.#out) {
      if (this.#out.size <= (this.#closed ? 0 : this.#keep)) return;
      if (uses > 0) continue;
      this.#out.delete(index);
      void doc.then((open) => open.close()).catch(() => undefined);
    }
  }

  /** Closes those that are open; one that is in use, once that is done. */
  async close(): Promise<void> {
    this.#closed = true;
    const idle = [...this.#out.values()].filter(({ uses }) => uses === 0).map(({ doc }) => doc.then((open) => open.close()).catch(() => undefined));
    for (const [index, { uses }] of this.#out) if (uses === 0) this.#out.delete(index);
    await Promise.all(idle);
  }
}

/** What is known of each file without having it open. */
export interface PartInfo {
  pages: readonly PageSize[];
  dates: FileDates;
}

/** The latest date any of the files gives: a version is as new as the newest sheet in it. */
export function latestDates(parts: readonly { dates: FileDates }[]): FileDates {
  const latest = (key: keyof FileDates) =>
    parts.reduce<string | null>((last, { dates }) => {
      const own = dates[key];
      return own !== null && (last === null || Date.parse(own) > Date.parse(last)) ? own : last;
    }, null);
  return { created: latest('created'), modified: latest('modified') };
}

const headOf = (parts: readonly PartInfo[]) => {
  const counts = parts.map(({ pages }) => pages.length);
  return { pages: parts.flatMap(({ pages }) => pages), dates: latestDates(parts), at: (page: number) => placeOf(counts, page) };
};

/** Several files to read from, as one. */
export function joinedExtraction(parts: readonly PartInfo[], shelf: Shelf<ExtractionDocument>): ExtractionDocument {
  const { pages, dates, at } = headOf(parts);
  return {
    pages,
    dates,
    extract: (pageIndex, turn) => {
      const { file, page } = at(pageIndex);
      return shelf.use(file, (doc) => doc.extract(page, turn));
    },
    rasterize: (region, width, height) => {
      const { file, page } = at(region.pageIndex);
      return shelf.use(file, (doc) => doc.rasterize({ ...region, pageIndex: page }, width, height));
    },
    close: () => shelf.close(),
  };
}

/** Several files to be shown, as one. */
export function joinedDocument<TSurface>(parts: readonly PartInfo[], shelf: Shelf<PdfDocument<TSurface>>): PdfDocument<TSurface> {
  const { pages, dates, at } = headOf(parts);
  return {
    pages,
    dates,
    render: (surface, region) => {
      if (region.pageIndex < 0 || region.pageIndex >= pages.length) throw new RangeError(`No page ${region.pageIndex}`);
      const { file, page } = at(region.pageIndex);
      let cancelled = false;
      let cancel = () => {
        cancelled = true;
      };
      const done = shelf.use(file, (doc) => {
        if (cancelled) return false;
        const job = doc.render(surface, { ...region, pageIndex: page });
        cancel = () => job.cancel();
        return job.done;
      });
      // Whoever looks at a sheet turns to the one after or before it: their
      // files are opened once this one is drawn, or each turn waits for that.
      void done.then(
        () => [file + 1, file - 1].forEach((next) => shelf.warm(next)),
        () => undefined,
      );
      return { done, cancel: () => cancel() };
    },
    texts: (pageIndex, turn) => {
      const { file, page } = at(pageIndex);
      return shelf.use(file, (doc) => doc.texts(page, turn));
    },
    release: (pageIndex) => {
      const { file, page } = at(pageIndex);
      shelf.ifOpen(file, (doc) => doc.release(page));
    },
    close: () => shelf.close(),
  };
}
