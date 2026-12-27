import { isRecordFile } from '../state/resume';
import type { Group } from '../state/stacks';

// What was dropped: files, and the files in folders. Which of them are
// folders has to be asked before the event is over, what is in them after.

const isPdf = (file: { name: string }) => /\.pdf$/iu.test(file.name);

const filesIn = (entry: FileSystemDirectoryEntry): Promise<FileSystemEntry[]> => {
  const reader = entry.createReader();
  const all: FileSystemEntry[] = [];
  // A reader hands them over a hundred at a time, and nothing at the end.
  return new Promise((resolve, reject) => {
    const more = () => reader.readEntries((some) => (some.length === 0 ? resolve(all) : (all.push(...some), more())), reject);
    more();
  });
};

const fileOf = (entry: FileSystemFileEntry): Promise<File> => new Promise((resolve, reject) => entry.file(resolve, reject));

/** The PDFs in a folder and in those in it. Files the system hides (._A-01.pdf) are none. */
async function pdfsIn(entry: FileSystemDirectoryEntry): Promise<File[]> {
  const found = await Promise.all(
    (await filesIn(entry)).map(async (one): Promise<File[]> => {
      if (one.name.startsWith('.')) return [];
      if (one.isDirectory) return pdfsIn(one as FileSystemDirectoryEntry);
      return isPdf(one) ? [await fileOf(one as FileSystemFileEntry)] : [];
    }),
  );
  return found.flat();
}

/**
 * A folder as it is meant: one with nothing in it but two folders of PDFs is
 * those two.
 */
export async function groupsIn(entry: FileSystemDirectoryEntry): Promise<Group<File>[]> {
  const inside = (await filesIn(entry)).filter(({ name }) => !name.startsWith('.'));
  if (!inside.some((one) => one.isFile && isPdf(one))) {
    const folders = await Promise.all(inside.filter((one) => one.isDirectory).map(async (one) => ({ folder: one.name, files: await pdfsIn(one as FileSystemDirectoryEntry) })));
    const full = folders.filter(({ files }) => files.length > 0);
    if (full.length === 2) return full;
  }
  return [{ folder: entry.name, files: await pdfsIn(entry) }];
}

/** Files chosen or dropped one by one, as one group. */
export const looseGroup = (files: readonly File[]): Group<File>[] => (files.length > 0 ? [{ folder: null, files }] : []);

/** All that was dropped: to be called while the event is handled. */
export function readDropped(transfer: DataTransfer | null): Promise<Group<File>[]> {
  const loose: File[] = [];
  const folders: FileSystemDirectoryEntry[] = [];
  for (const item of transfer?.items ?? []) {
    if (item.kind !== 'file') continue;
    const entry = item.webkitGetAsEntry?.();
    if (entry?.isDirectory) folders.push(entry as FileSystemDirectoryEntry);
    else {
      const file = item.getAsFile();
      if (file) loose.push(file);
    }
  }
  return Promise.all(folders.map(groupsIn)).then((groups) => [...looseGroup(loose), ...groups.flat()]);
}

/** Without the records among them: those, and the PDFs in their groups. */
export function apartFromRecords(groups: readonly Group<File>[]): { records: File[]; pdfs: Group<File>[] } {
  return {
    records: groups.flatMap(({ files }) => files.filter(isRecordFile)),
    pdfs: groups.map(({ folder, files }) => ({ folder, files: files.filter((file) => !isRecordFile(file)) })).filter(({ files, folder }) => files.length > 0 || folder !== null),
  };
}
