/// <reference lib="webworker" />
import { OPS, PDFDateString, PDFWorker, getDocument } from 'pdfjs-dist';
import parseWorkerSrc from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { PdfOpenError } from '../core/engine';
import { FlowTimeoutError } from '../core/flow/diff';
import { orderOfFiles } from '../core/files/survey';
import { runPipeline } from '../core/pipeline';
import { createPdfjsExtractor } from '../engine/pdfjsExtractor';
import { NoFilterFactory, OffscreenCanvasFactory } from '../engine/workerCanvas';
import type { ArrangeEvent, ArrangeRequest, PipelineEvent, PipelineInput, PipelineRequest } from './protocol';
import { startWorker } from './spawn';

// The whole comparison runs here, off the main thread: bytes in, Report out.
// pdf.js parses in a worker of its own, nested under this one. Both are
// started from blob: URLs, so that the page's policy holds in them (see spawn.ts).

declare const self: DedicatedWorkerGlobalScope;

const send = (event: PipelineEvent | ArrangeEvent) => self.postMessage(event);

const reading = (file: File) => async () => new Uint8Array(await file.arrayBuffer());

function engineFor(assetBase: string) {
  const asset = (dir: string) => new URL(`${dir}/`, assetBase).href;
  // Of a version that is several files, each is opened a few times over: a
  // parser that is done with one takes the next. They end with this worker.
  const idle: PDFWorker[] = [];
  return createPdfjsExtractor({ getDocument, OPS, PDFDateString }, () => {
    const worker = idle.pop() ?? PDFWorker.create({ port: startWorker(parseWorkerSrc, import.meta.url) });
    return {
      params: {
        worker,
        // Without this pdf.js resolves URLs against `document`, which a
        // Worker does not have.
        useWorkerFetch: true,
        cMapUrl: asset('cmaps'),
        cMapPacked: true,
        standardFontDataUrl: asset('standard_fonts'),
        wasmUrl: asset('wasm'),
        iccUrl: asset('iccs'),
        // For the pixel comparison: pages are drawn here, on OffscreenCanvas.
        // Glyphs are drawn as paths, since a Worker has no document to load
        // fonts into; both versions are drawn the same way.
        CanvasFactory: OffscreenCanvasFactory,
        FilterFactory: NoFilterFactory,
        disableFontFace: true,
      },
      dispose: () => void idle.push(worker),
    };
  });
}

async function arrange(data: ArrangeRequest): Promise<void> {
  const toRead = ({ file, pageCount }: ArrangeRequest['old'][number]) => ({ name: file.name, pageCount, read: reading(file) });
  try {
    const order = await orderOfFiles(data.old.map(toRead), data.new.map(toRead), engineFor(data.assetBase), (done, total) => send({ type: 'arranging', done, total }));
    send({ type: 'arranged', order });
  } catch (error) {
    send({ type: 'error', message: error instanceof Error ? error.message : String(error) });
  }
}

const versionOf = (input: PipelineInput) =>
  'bytes' in input ? input : { name: input.name, files: input.files.map((file) => ({ name: file.name, read: reading(file) })) };

self.onmessage = async ({ data }: MessageEvent<PipelineRequest | ArrangeRequest>) => {
  if (data.type === 'arrange') return arrange(data);
  if (data.type !== 'run') return;
  try {
    const report = await runPipeline(
      versionOf(data.old),
      versionOf(data.new),
      {
        engine: engineFor(data.assetBase),
        tool: { name: 'pdf-sabun', version: __APP_VERSION__ },
        now: () => new Date(),
        mode: data.mode,
      },
      {
        onOpen: (dates) => send({ type: 'opened', dates }),
        onKind: (recognized) => send({ type: 'kind', recognized }),
        // The page asks its user, and starts over with the answer: this run ends here, waiting.
        onUnsure: () => {
          send({ type: 'ask' });
          return new Promise<never>(() => undefined);
        },
        onRead: (done, total) => send({ type: 'reading', done, total }),
        onStart: (pairs) => send({ type: 'started', pairs: [...pairs] }),
        onPage: (page, items, repeated, absorbed) => send({ type: 'page', page, items, repeated, absorbed }),
      },
    );
    send({ type: 'done', report });
  } catch (error) {
    send({
      type: 'error',
      reason:
        error instanceof PdfOpenError
          ? error.reason
          : error instanceof FlowTimeoutError
            ? 'timeout'
            : 'internal',
      message: error instanceof Error ? error.message : String(error),
    });
  }
};
