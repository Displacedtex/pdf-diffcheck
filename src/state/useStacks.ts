import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { PdfOpenError, type PdfDocument, type PdfEngine } from '../core/engine';
import { Shelf, joinedDocument } from '../core/files/shelf';
import { DEFAULT_PARAMS } from '../core/params';
import pipelineWorker from '../worker/pipeline.worker.ts?worker&url';
import type { ArrangeEvent, ArrangeRequest } from '../worker/protocol';
import { startWorker } from '../worker/spawn';
import { EMPTY_STACKS, SIDES, canStart, placeGroups, readyFiles, stacksReducer, type Group, type Side, type Stacks, type StacksAction } from './stacks';

// The two piles of files, with what is done to the files themselves: they are
// opened to see what they are, and put in order and handed on once their user
// says so.

/** How many files are looked at at a time. */
const AT_ONCE = 4;
/** How many files of a version stay open to be shown. */
const SHOWN_OPEN = 6;

/** A version ready to be shown and compared. */
export interface StackedVersion<TSurface> {
  /** What it goes by: its folder, else its first file. */
  name: string;
  files: readonly File[];
  /** Where it is more than one file. */
  parts?: readonly { name: string; pageCount: number }[];
  display: PdfDocument<TSurface>;
}

/** Why the last files put in were not taken; `times`: anew each time. */
export interface StackNotice {
  kind: 'which' | 'noPdf';
  times: number;
}

/** In which order to put the files: by what is on their pages; where that fails, as they stand. */
function askOrder(request: ArrangeRequest, onRead: (done: number, total: number) => void): { order: Promise<{ old: number[]; new: number[] }>; stop: () => void } {
  const worker = startWorker(pipelineWorker, import.meta.url);
  const order = new Promise<{ old: number[]; new: number[] }>((resolve) => {
    const asTheyStand = () => resolve({ old: request.old.map((_, n) => n), new: request.new.map((_, n) => n) });
    worker.onmessage = ({ data }: MessageEvent<ArrangeEvent>) => {
      if (data.type === 'arranging') return onRead(data.done, data.total);
      worker.terminate();
      if (data.type === 'arranged') resolve(data.order);
      else asTheyStand();
    };
    worker.onerror = () => {
      worker.terminate();
      asTheyStand();
    };
    worker.postMessage(request);
  });
  return { order, stop: () => worker.terminate() };
}

export function useStacks<TSurface>(engine: PdfEngine<TSurface>, onReady: (versions: Record<Side, StackedVersion<TSurface>>) => void) {
  const [stacks, dispatch] = useReducer(stacksReducer<File>, EMPTY_STACKS as Stacks<File>);
  const [notice, setNotice] = useState<StackNotice | null>(null);
  const [arranging, setArranging] = useState<{ done: number; total: number } | null>(null);
  const now = useRef(stacks);
  now.current = stacks;
  /** What is in the piles once all that was dispatched is in them. */
  const change = useCallback((action: StacksAction<File>) => {
    now.current = stacksReducer(now.current, action);
    dispatch(action);
  }, []);

  const nextId = useRef(1);
  const waiting = useRef<{ id: number; file: File }[]>([]);
  const busy = useRef(0);
  const look = useCallback(() => {
    while (busy.current < AT_ONCE) {
      const next = waiting.current.shift();
      if (!next) return;
      const { id, file } = next;
      const swappedAfter = DEFAULT_PARAMS.suggest.swappedAfter;
      busy.current++;
      file
        .arrayBuffer()
        .then((buffer) => engine.open(new Uint8Array(buffer)))
        .then(
          (doc) => {
            change({ type: 'opened', id, pages: doc.pages, dates: doc.dates, swappedAfter });
            return doc.close();
          },
          (error: unknown) => change({ type: 'failed', id, reason: error instanceof PdfOpenError ? error.reason : 'unknown', swappedAfter }),
        )
        .catch(() => undefined)
        .finally(() => {
          busy.current--;
          look();
        });
    }
  }, [engine, change]);

  /** Files are put in order only as long as they stay as they are. */
  const stopping = useRef<(() => void) | null>(null);
  const stop = useCallback(() => {
    stopping.current?.();
    stopping.current = null;
    setArranging(null);
  }, []);
  useEffect(() => stop, [stop]);

  const place = useCallback(
    (side: Side, folder: string | null, files: readonly File[]) => {
      const added = files.map((file) => ({ id: nextId.current++, name: file.name, file }));
      change({ type: 'add', side, folder, files: added });
      waiting.current.push(...added);
      look();
    },
    [change, look],
  );
  const say = useCallback((kind: StackNotice['kind']) => setNotice((last) => ({ kind, times: (last?.times ?? 0) + 1 })), []);

  const add = useCallback(
    (groups: readonly Group<File>[], onto: Side | null) => {
      const full = groups.filter(({ files }) => files.length > 0);
      if (full.length === 0) {
        if (groups.length > 0) say('noPdf');
        return;
      }
      const placed = placeGroups(full, now.current, onto);
      if (!placed) return say('which');
      stop();
      setNotice(null);
      for (const { side, folder, files } of placed.placed) place(side, folder, files);
      if (placed.undecided) change({ type: 'undecided' });
    },
    [place, say, stop, change],
  );
  /** Everything that is done to the piles by hand: what was said, and what was being done, is over. */
  const by = useCallback(
    (action: StacksAction<File>) => {
      stop();
      setNotice(null);
      change(action);
    },
    [change, stop],
  );
  const clear = useCallback(() => {
    waiting.current = [];
    for (const side of SIDES) by({ type: 'empty', side });
  }, [by]);
  const put = useCallback(
    (files: Record<Side, readonly File[]>) => {
      clear();
      for (const side of SIDES) place(side, null, files[side]);
    },
    [clear, place],
  );

  const start = useCallback(() => {
    const { old: older, new: newer } = now.current;
    if (stopping.current || !canStart(now.current)) return;
    const ready = { old: readyFiles(older), new: readyFiles(newer) };
    const handOn = (order: Record<Side, number[]>) => {
      const version = (side: Side): StackedVersion<TSurface> => {
        const files = order[side].map((n) => ready[side][n]!);
        const shelf = new Shelf(
          files.map(({ file }) => async () => engine.open(new Uint8Array(await file.arrayBuffer()))),
          SHOWN_OPEN,
        );
        return {
          name: files.length === 1 ? files[0]!.name : (now.current[side].folder ?? files[0]!.name),
          files: files.map(({ file }) => file),
          ...(files.length > 1 && { parts: files.map(({ name, pages }) => ({ name, pageCount: pages.length })) }),
          display: joinedDocument(files, shelf),
        };
      };
      onReady({ old: version('old'), new: version('new') });
    };
    if (ready.old.length === 1 && ready.new.length === 1) return handOn({ old: [0], new: [0] });
    const listed = (side: Side) => ready[side].map(({ file, pages }) => ({ file, pageCount: pages.length }));
    const total = [...ready.old, ...ready.new].reduce((sum, { pages }) => sum + pages.length, 0);
    setArranging({ done: 0, total });
    const asked = askOrder({ type: 'arrange', old: listed('old'), new: listed('new'), assetBase: new URL('pdfjs/', document.baseURI).href }, (done, all) => setArranging({ done, total: all }));
    stopping.current = asked.stop;
    void asked.order.then((order) => {
      if (stopping.current !== asked.stop) return;
      handOn(order);
      stop();
    });
  }, [engine, onReady, stop]);

  return {
    stacks,
    notice,
    arranging,
    add,
    put,
    start,
    clear,
    remove: useCallback((id: number) => by({ type: 'remove', id }), [by]),
    empty: useCallback((side: Side) => by({ type: 'empty', side }), [by]),
    swap: useCallback(() => by({ type: 'swap' }), [by]),
  };
}

export type StacksHandle = Omit<ReturnType<typeof useStacks>, 'put'>;
