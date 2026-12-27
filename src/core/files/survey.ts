import type { ExtractionEngine } from '../engine';
import { pageSignature, type PageSignature } from '../pagePairing';
import { DEFAULT_PARAMS, type PipelineParams } from '../params';
import { arrangeFiles, type FileInSet } from './arrange';

/** A file to read; `pageCount`: known from having had it open, to say how far the reading has come. */
export interface FileToRead {
  name: string;
  pageCount: number;
  read(): Promise<Uint8Array>;
}

/**
 * Reads every page of the files of two versions once, and says in which
 * order to put them (see arrangeFiles): places in the lists given.
 */
export async function orderOfFiles(
  older: readonly FileToRead[],
  newer: readonly FileToRead[],
  engine: ExtractionEngine,
  onRead: (done: number, total: number) => void = () => {},
  params: PipelineParams = DEFAULT_PARAMS,
): Promise<{ old: number[]; new: number[] }> {
  const total = [...older, ...newer].reduce((sum, { pageCount }) => sum + pageCount, 0);
  let done = 0;
  const survey = async (files: readonly FileToRead[]): Promise<FileInSet[]> => {
    const sets: FileInSet[] = [];
    for (const { name, read } of files) {
      const doc = await engine.open(await read());
      try {
        const pages: PageSignature[] = [];
        for (let n = 0; n < doc.pages.length; n++) {
          pages.push(pageSignature(await doc.extract(n)));
          onRead(++done, total);
        }
        sets.push({ name, pages });
      } finally {
        await doc.close();
      }
    }
    return sets;
  };
  const [old, now] = await Promise.all([survey(older), survey(newer)]);
  return arrangeFiles(old, now, params.pairing);
}
