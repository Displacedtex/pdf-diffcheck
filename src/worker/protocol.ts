import type { PagePair } from '../core/align';
import type { FileDates, OpenFailure } from '../core/engine';
import type { ChangeItem, CompareMode, PageReport, Recognized, Report } from '../core/report';
import type { Absorbed } from '../core/repeats';

// Messages between the page and the pipeline worker.

export type PipelineInput =
  | {
      name: string;
      /** Transferred: the sender's copy is gone after posting. */
      bytes: Uint8Array;
    }
  /** A version that is several files, in the order they are compared in: each is read where it is needed. */
  | { name: string; files: readonly File[] };

export interface PipelineRequest {
  type: 'run';
  old: PipelineInput;
  new: PipelineInput;
  /** How to compare the two; 'auto': as the files look (see core/kind.ts). */
  mode: CompareMode | 'auto';
  /** Where pdf.js's data files (cmaps, fonts, …) are served, same origin. */
  assetBase: string;
}

/**
 * Versions that are several files: in which order to put them (see
 * files/arrange.ts), asked before they are compared or shown.
 */
export interface ArrangeRequest {
  type: 'arrange';
  old: readonly { file: File; pageCount: number }[];
  new: readonly { file: File; pageCount: number }[];
  assetBase: string;
}

export type ArrangeEvent =
  | { type: 'arranging'; done: number; total: number }
  /** Places in the lists sent. */
  | { type: 'arranged'; order: { old: number[]; new: number[] } }
  | { type: 'error'; message: string };

export type PipelineEvent =
  /** Both files are open: when each says it was made and last changed. */
  | { type: 'opened'; dates: { old: FileDates; new: FileDates } }
  /** Mode 'auto': what the files were taken for, before they are compared so. */
  | { type: 'kind'; recognized: Recognized }
  /**
   * Mode 'auto': the tool cannot tell how to compare the files, and waits.
   * Nothing more comes: the answer is a new request, with the mode chosen.
   */
  | { type: 'ask' }
  /** Flowing text: so many pages of the two files together have been read. */
  | { type: 'reading'; done: number; total: number }
  /**
   * Page against page: the pages have been paired; they are compared in this
   * order. Also sent where flowing text was asked for and a file has no text.
   */
  | { type: 'started'; pairs: PagePair[] }
  /**
   * Page against page: one more pair of pages is done. `items` are new on it;
   * `repeated` are the ids of items of the pages before it that are on it too
   * (see ChangeItem.repeats); `absorbed`, items of those pages that are from
   * now on part of another one (see takeRepeats).
   */
  | { type: 'page'; page: PageReport; items: ChangeItem[]; repeated: string[]; absorbed: Absorbed[] }
  | { type: 'done'; report: Report }
  /** 'timeout': the two texts could not be compared within the time allowed. */
  | { type: 'error'; reason: OpenFailure | 'internal' | 'timeout'; message: string };
