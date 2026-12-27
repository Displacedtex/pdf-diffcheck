// Of files put one after the other: which page is of which.

/** For each file, the number of its first page, counted over all of them. */
export function firstPages(counts: readonly number[]): number[] {
  let sum = 0;
  return counts.map((count) => (sum += count) - count);
}

/** The file a page is in, and its number there (from 0), of files put one after the other. */
export function placeOf(counts: readonly number[], page: number): { file: number; page: number } {
  let file = 0;
  let left = page;
  while (file < counts.length - 1 && left >= counts[file]!) left -= counts[file++]!;
  return { file, page: left };
}

/** What is asked of a version to say where a page of it is. */
export interface InFiles {
  name: string;
  parts?: readonly { name: string; pageCount: number }[];
}

/**
 * The file a page of a version is in, where that is several files, and its
 * number there (from 0); `only`: that file has no other page. Of a version
 * that is one file, that.
 */
export function inFile({ name, parts }: InFiles, page: number): { name: string; page: number; only: boolean } {
  if (!parts) return { name, page, only: false };
  const at = placeOf(parts.map(({ pageCount }) => pageCount), page);
  const part = parts[at.file]!;
  return { name: part.name, page: at.page, only: part.pageCount === 1 };
}

/** Pages of a version (from 0, in order), file by file. */
export function byFile(version: InFiles, pages: readonly number[]): { name: string; pages: number[]; only: boolean }[] {
  const files: { name: string; first: number; pages: number[]; only: boolean }[] = [];
  for (const at of pages) {
    const { name, page, only } = inFile(version, at);
    const last = files.at(-1);
    if (last && last.first === at - page) last.pages.push(page);
    else files.push({ name, first: at - page, pages: [page], only });
  }
  return files.map(({ first: _, ...file }) => file);
}
