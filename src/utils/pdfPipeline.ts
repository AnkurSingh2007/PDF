import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { PDFDocument } from 'pdf-lib';
import type { InvertWorkerRequest, InvertWorkerResponse } from '../workers/invertWorker.ts';

// Point PDF.js to the Vite-bundled worker (works offline & on GitHub Pages)
pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export type PdfDocumentHandle = pdfjsLib.PDFDocumentProxy;
export type PageSizeMode = 'srs-1280x720' | 'match-source';

export interface LoadedPdf {
  pdfDoc: PdfDocumentHandle;
  numPages: number;
}

export interface ConversionProgress {
  currentPage: number;
  completed: number;
  total: number;
  percent: number;
  elapsedMs: number;
  pagesPerSec: number;
  etaMs: number | null;
}

export interface ConversionPreview {
  pageNum: number;
  originalUrl: string;
  invertedUrl: string;
}

export interface ConvertPdfBatchOptions {
  pdfDoc: PdfDocumentHandle;
  startPage: number;
  endPage: number;
  dpi?: number;
  pageSizeMode?: PageSizeMode;
  onProgress?: (progress: ConversionProgress) => void;
  onPreviewReady?: (preview: ConversionPreview) => void;
  abortSignal?: AbortSignal;
}

export interface ConvertPdfBatchResult {
  blob: Blob;
  pageCount: number;
  elapsedMs: number;
}

/**
 * Loads a PDF file and returns its document handle and page count.
 */
export async function loadPdfDocument(file: File): Promise<LoadedPdf> {
  const arrayBuffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: arrayBuffer });
  const pdfDoc = await loadingTask.promise;
  return { pdfDoc, numPages: pdfDoc.numPages };
}

function createInvertWorker(): Worker {
  return new Worker(
    new URL('../workers/invertWorker.ts', import.meta.url),
    { type: 'module' }
  );
}

/**
 * Renders a single page onto a reusable offscreen canvas at target DPI and sends it to the Web Worker.
 */
async function processSinglePage(
  pdfDoc: PdfDocumentHandle,
  pageNum: number,
  dpi: number,
  worker: Worker,
  canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
  capturePreview = false
): Promise<{
  pngBuffer: ArrayBuffer;
  originalPreviewUrl: string | null;
  sourceWidthPt: number;
  sourceHeightPt: number;
}> {
  const page = await pdfDoc.getPage(pageNum);
  const scale = dpi / 72.0; // FR-2: 108 DPI / 72 = 1.5x -> 1280x720 pt becomes 1920x1080 px
  const baseViewport = page.getViewport({ scale: 1.0 });
  const viewport = page.getViewport({ scale });

  const width = Math.round(viewport.width);
  const height = Math.round(viewport.height);

  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }

  let rgbaBuffer: ArrayBuffer;
  let originalPreviewUrl: string | null = null;

  try {
    await page.render({ canvasContext: ctx, viewport }).promise;

    if (capturePreview) {
      originalPreviewUrl = canvas.toDataURL('image/jpeg', 0.85);
    }

    const imageData = ctx.getImageData(0, 0, width, height);
    rgbaBuffer = imageData.data.buffer;
  } finally {
    // FR-6: Immediately release PDF.js page resources
    page.cleanup();
  }

  // Send pixel buffer to Web Worker (zero-copy transfer)
  const pngBuffer = await new Promise<ArrayBuffer>((resolve, reject) => {
    worker.onmessage = (e: MessageEvent<InvertWorkerResponse>) => {
      resolve(e.data.pngBuffer);
    };
    worker.onerror = (err: ErrorEvent) => {
      reject(new Error(err.message || 'Worker failed while inverting page.'));
    };

    const request: InvertWorkerRequest = { rgbaBuffer, width, height, pageNum };
    worker.postMessage(request, [rgbaBuffer]);
  });

  return {
    pngBuffer,
    originalPreviewUrl,
    sourceWidthPt: baseViewport.width,
    sourceHeightPt: baseViewport.height,
  };
}

/**
 * Renders and inverts a single page for instant Before/After preview before running a full batch.
 */
export async function previewSinglePage(
  pdfDoc: PdfDocumentHandle,
  pageNum: number,
  dpi = 108
): Promise<ConversionPreview> {
  const worker = createInvertWorker();
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });

  if (!ctx) {
    worker.terminate();
    throw new Error('Failed to acquire 2D canvas rendering context.');
  }

  try {
    const { pngBuffer, originalPreviewUrl } = await processSinglePage(
      pdfDoc,
      pageNum,
      dpi,
      worker,
      canvas,
      ctx,
      true
    );

    const invertedBlob = new Blob([pngBuffer], { type: 'image/png' });
    return {
      pageNum,
      originalUrl: originalPreviewUrl ?? '',
      invertedUrl: URL.createObjectURL(invertedBlob),
    };
  } finally {
    canvas.width = 0;
    canvas.height = 0;
    worker.terminate();
  }
}

/**
 * Converts a batch of pages [startPage, endPage] into a high-contrast grayscale PDF.
 */
export async function convertPdfBatch({
  pdfDoc,
  startPage,
  endPage,
  dpi = 108,
  pageSizeMode = 'srs-1280x720',
  onProgress,
  onPreviewReady,
  abortSignal,
}: ConvertPdfBatchOptions): Promise<ConvertPdfBatchResult> {
  const worker = createInvertWorker();
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });

  if (!ctx) {
    worker.terminate();
    throw new Error('Failed to acquire 2D canvas rendering context.');
  }

  const startedAt = performance.now();

  try {
    const outPdf = await PDFDocument.create();
    const totalBatchPages = endPage - startPage + 1;

    for (let pageNum = startPage; pageNum <= endPage; pageNum++) {
      if (abortSignal?.aborted) {
        throw new Error('Conversion cancelled by user.');
      }

      const isFirstPage = pageNum === startPage;
      const { pngBuffer, originalPreviewUrl, sourceWidthPt, sourceHeightPt } =
        await processSinglePage(pdfDoc, pageNum, dpi, worker, canvas, ctx, isFirstPage);

      if (abortSignal?.aborted) {
        throw new Error('Conversion cancelled by user.');
      }

      // Emit Before/After preview on the first page of the batch
      if (isFirstPage && onPreviewReady && originalPreviewUrl) {
        const invertedBlob = new Blob([pngBuffer], { type: 'image/png' });
        onPreviewReady({
          pageNum,
          originalUrl: originalPreviewUrl,
          invertedUrl: URL.createObjectURL(invertedBlob),
        });
      }

      // FR-5: Embed grayscale PNG onto 1280 x 720 pt page (or matched source dimensions)
      const embeddedPng = await outPdf.embedPng(pngBuffer);
      const targetWidth = pageSizeMode === 'match-source' ? sourceWidthPt : 1280;
      const targetHeight = pageSizeMode === 'match-source' ? sourceHeightPt : 720;
      const pdfPage = outPdf.addPage([targetWidth, targetHeight]);
      pdfPage.drawImage(embeddedPng, {
        x: 0,
        y: 0,
        width: targetWidth,
        height: targetHeight,
      });

      const completed = pageNum - startPage + 1;
      const elapsedMs = performance.now() - startedAt;
      const pagesPerSec = elapsedMs > 0 ? (completed / elapsedMs) * 1000 : 0;
      const remaining = totalBatchPages - completed;
      const etaMs =
        completed > 0 && remaining > 0 ? (elapsedMs / completed) * remaining : 0;

      onProgress?.({
        currentPage: pageNum,
        completed,
        total: totalBatchPages,
        percent: Math.round((completed / totalBatchPages) * 100),
        elapsedMs,
        pagesPerSec,
        etaMs,
      });
    }

    const pdfBytes = await outPdf.save();
    return {
      blob: new Blob([pdfBytes.slice()], { type: 'application/pdf' }),
      pageCount: totalBatchPages,
      elapsedMs: performance.now() - startedAt,
    };
  } finally {
    // FR-6: Release canvas backing store and terminate worker
    canvas.width = 0;
    canvas.height = 0;
    worker.terminate();
  }
}
