import { createContext, useContext } from 'react';
import { inFile, type InFiles } from '../core/files/place';
import type { Messages } from '../i18n';

// What the two versions, and their pages, are called by the files they are.

/** The two versions on the result page. */
export interface Versions {
  old: InFiles;
  new: InFiles;
}

export const VersionsContext = createContext<Versions>({ old: { name: '' }, new: { name: '' } });
export const useVersions = () => useContext(VersionsContext);

const stem = (name: string) => name.replace(/\.pdf$/iu, '');

/** It goes by its first file: the files came in no folder of their own. */
const byFirst = ({ name, parts }: InFiles) => parts?.[0]?.name === name;

/** What a version is called: its file; of several, their folder or the first of them, and how many they are. */
export function versionName(version: InFiles, t: Messages): string {
  const { name, parts } = version;
  if (!parts) return name;
  return byFirst(version) ? t.files.andMore(name, parts.length - 1) : t.files.inFolder(name, parts.length);
}

/** The same in the name of a file exported. */
export function exportName(version: InFiles, t: Messages): string {
  const { name, parts } = version;
  return parts && byFirst(version) ? t.files.stemAndMore(stem(name), parts.length - 1) : name;
}

/** …and with every file, a line each, for where the pointer rests. */
export const versionFiles = (version: InFiles, t: Messages): string =>
  [versionName(version, t), ...(version.parts ?? []).map(({ name }) => name)].join('\n');

/** The file a page (from 0) of a version is in, with its number there where it has others; '' of a version that is one file. */
export function fileOfPage(version: InFiles, page: number | null | undefined, t: Messages): string {
  if (!version.parts || page == null) return '';
  const { name, page: at, only } = inFile(version, page);
  return only ? stem(name) : t.files.page(stem(name), at + 1);
}

/** The file of a pair of pages: the new one, or the old one where that is all there is. '' where neither version is several files. */
export function fileOfPair(versions: Versions, page: { old: number | null; new: number | null } | undefined, t: Messages): string {
  if (!page || (!versions.old.parts && !versions.new.parts)) return '';
  const side = page.new !== null ? 'new' : 'old';
  return versions[side].parts ? fileOfPage(versions[side], page[side], t) : t.files.page(stem(versions[side].name), page[side]! + 1);
}

/** …of both, where they are not called the same: for where the pointer rests. */
export function filesOfPair(versions: Versions, page: { old: number | null; new: number | null } | undefined, t: Messages): string {
  const one = fileOfPair(versions, page, t);
  if (one === '' || !page || page.old === null || page.new === null) return one;
  const old = fileOfPair(versions, { old: page.old, new: null }, t);
  return old === one ? one : `${t.sheet.side(t.slot.old, old)}\n${t.sheet.side(t.slot.new, one)}`;
}
