import { useEffect, useId, useRef, useState } from 'react';
import { PreviewComparison } from './components/PreviewComparison.tsx';
import {
  buildOutputFilename,
  formatBytes,
  formatDuration,
  generateBatchPresets,
  validatePageRange,
} from './utils/batchUtils.ts';
import type {
  ConversionPreview,
  ConversionProgress,
  PageSizeMode,
  PdfDocumentHandle,
} from './utils/pdfPipeline.ts';

type PdfPipelineModule = typeof import('./utils/pdfPipeline.ts');

interface ExportSummary {
  filename: string;
  downloadUrl: string;
  byteSize: number;
  pageCount: number;
  elapsedMs: number;
  startPage: number;
  endPage: number;
}

let pipelinePromise: Promise<PdfPipelineModule> | null = null;
function loadPdfPipeline(): Promise<PdfPipelineModule> {
  if (!pipelinePromise) {
    pipelinePromise = import('./utils/pdfPipeline.ts');
  }
  return pipelinePromise;
}

function triggerDownload(url: string, filename: string): void {
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export default function App() {
  const [file, setFile] = useState<File | null>(null);
  const [pdfDoc, setPdfDoc] = useState<PdfDocumentHandle | null>(null);
  const [numPages, setNumPages] = useState(0);

  const [startPage, setStartPage] = useState(1);
  const [endPage, setEndPage] = useState(100);
  const [dpi, setDpi] = useState(108);
  const [pageSizeMode, setPageSizeMode] = useState<PageSizeMode>('srs-1280x720');

  const [isLoadingFile, setIsLoadingFile] = useState(false);
  const [isPreviewing, setIsPreviewing] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [progress, setProgress] = useState<ConversionProgress | null>(null);
  const [preview, setPreview] = useState<ConversionPreview | null>(null);
  const [exportSummary, setExportSummary] = useState<ExportSummary | null>(null);
  const [error, setError] = useState('');
  const [statusMessage, setStatusMessage] = useState('');

  const abortControllerRef = useRef<AbortController | null>(null);
  const previewUrlRef = useRef<string | null>(null);
  const exportUrlRef = useRef<string | null>(null);
  const pdfDocRef = useRef<PdfDocumentHandle | null>(null);

  const uploadId = useId();
  const startPageId = useId();
  const endPageId = useId();
  const dpiId = useId();
  const pageSizeId = useId();
  const progressId = useId();
  const errorId = useId();

  const revokePreviewUrl = () => {
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
  };

  const revokeExportUrl = () => {
    if (exportUrlRef.current) {
      URL.revokeObjectURL(exportUrlRef.current);
      exportUrlRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
      revokePreviewUrl();
      revokeExportUrl();
      void pdfDocRef.current?.destroy();
    };
  }, []);

  const handleFileSelect = async (selectedFile: File | undefined) => {
    if (!selectedFile) return;

    const isPdf =
      selectedFile.type === 'application/pdf' ||
      selectedFile.name.toLowerCase().endsWith('.pdf');
    if (!isPdf) {
      setError('Please select a valid PDF file.');
      return;
    }

    setError('');
    setStatusMessage('');
    setIsLoadingFile(true);
    revokePreviewUrl();
    revokeExportUrl();
    setPreview(null);
    setExportSummary(null);
    setProgress(null);
    setFile(selectedFile);

    if (pdfDocRef.current) {
      void pdfDocRef.current.destroy();
      pdfDocRef.current = null;
    }

    try {
      const { loadPdfDocument } = await loadPdfPipeline();
      const { pdfDoc: loadedDoc, numPages: total } = await loadPdfDocument(selectedFile);
      pdfDocRef.current = loadedDoc;
      setPdfDoc(loadedDoc);
      setNumPages(total);
      setStartPage(1);
      setEndPage(Math.min(100, total));
      setStatusMessage(`Loaded ${selectedFile.name} with ${total} pages.`);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      setError(`Failed to load PDF: ${message}`);
    } finally {
      setIsLoadingFile(false);
    }
  };

  const batchPresets = generateBatchPresets(numPages);
  const hasRangeError = error.startsWith('Invalid page range');
  const isBusy = isLoadingFile || isPreviewing || isProcessing;

  const updatePreview = (nextPreview: ConversionPreview) => {
    revokePreviewUrl();
    previewUrlRef.current = nextPreview.invertedUrl;
    setPreview(nextPreview);
  };

  const handlePreviewFirstPage = async () => {
    if (!pdfDoc) return;
    const rangeError = validatePageRange(startPage, endPage, numPages);
    if (rangeError) {
      setError(rangeError);
      return;
    }

    setError('');
    setIsPreviewing(true);
    try {
      const { previewSinglePage } = await loadPdfPipeline();
      const nextPreview = await previewSinglePage(pdfDoc, startPage, dpi);
      updatePreview(nextPreview);
      setStatusMessage(`Generated preview for page ${startPage}.`);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Preview failed.';
      setError(message);
    } finally {
      setIsPreviewing(false);
    }
  };

  const handleConvert = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!pdfDoc || !file) return;

    const rangeError = validatePageRange(startPage, endPage, numPages);
    if (rangeError) {
      setError(rangeError);
      return;
    }

    setError('');
    setStatusMessage('');
    setIsProcessing(true);
    setProgress({
      currentPage: startPage,
      completed: 0,
      total: endPage - startPage + 1,
      percent: 0,
      elapsedMs: 0,
      pagesPerSec: 0,
      etaMs: null,
    });

    revokePreviewUrl();
    revokeExportUrl();
    setPreview(null);
    setExportSummary(null);

    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const { convertPdfBatch } = await loadPdfPipeline();
      const result = await convertPdfBatch({
        pdfDoc,
        startPage,
        endPage,
        dpi,
        pageSizeMode,
        onProgress: setProgress,
        onPreviewReady: updatePreview,
        abortSignal: controller.signal,
      });

      const outputName = buildOutputFilename(file.name, startPage, endPage);
      const downloadUrl = URL.createObjectURL(result.blob);
      exportUrlRef.current = downloadUrl;

      setExportSummary({
        filename: outputName,
        downloadUrl,
        byteSize: result.blob.size,
        pageCount: result.pageCount,
        elapsedMs: result.elapsedMs,
        startPage,
        endPage,
      });

      triggerDownload(downloadUrl, outputName);
      setStatusMessage(`Completed conversion and downloaded ${outputName}.`);
    } catch (err) {
      if (err instanceof Error && err.message === 'Conversion cancelled by user.') {
        setStatusMessage('Conversion cancelled.');
      } else {
        const message = err instanceof Error ? err.message : 'Conversion failed.';
        setError(message);
      }
    } finally {
      setIsProcessing(false);
      abortControllerRef.current = null;
    }
  };

  const handleCancel = () => {
    abortControllerRef.current?.abort();
  };

  const handleSelectNextBatch = () => {
    if (!exportSummary || exportSummary.endPage >= numPages) return;
    const nextStart = exportSummary.endPage + 1;
    const nextEnd = Math.min(nextStart + 99, numPages);
    setStartPage(nextStart);
    setEndPage(nextEnd);
    setError('');
  };

  return (
    <div className="mx-auto max-w-5xl px-5 py-8 text-slate-50">
      <header className="mb-6">
        <div className="mb-2 inline-flex items-center gap-2 rounded-full border border-sky-400/30 bg-sky-400/10 px-3 py-1 text-xs font-medium text-sky-300">
          <span>100% Client-Side</span>
          <span aria-hidden="true">•</span>
          <span>Zero Server Upload</span>
        </div>
        <h1 className="mb-1.5 text-3xl font-bold tracking-tight">
          Dark-to-Light High-Contrast PDF Converter
        </h1>
        <p className="text-slate-400">
          HSV luminance remapping, 2×2 colored stroke dilation, and 8-bit
          grayscale PDF re-assembly in your browser.
        </p>
      </header>

      <main className="space-y-6">
        {/* File Upload Dropzone */}
        <section
          aria-label="PDF Upload"
          className={`relative rounded-xl border-2 border-dashed bg-slate-800 p-9 text-center transition-colors focus-within:border-sky-400 focus-within:ring-2 focus-within:ring-sky-400/40 ${
            isDragging
              ? 'border-sky-400 bg-slate-800/90'
              : 'border-slate-700 hover:border-sky-400'
          }`}
          onMouseEnter={() => {
            void loadPdfPipeline();
          }}
          onDragOver={(e) => {
            e.preventDefault();
            if (!isBusy) setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            if (!isBusy) {
              void handleFileSelect(e.dataTransfer.files[0]);
            }
          }}
        >
          <input
            type="file"
            id={uploadId}
            accept="application/pdf"
            className="visually-hidden"
            onChange={(e) => {
              void handleFileSelect(e.target.files?.[0]);
            }}
            disabled={isBusy}
          />
          <label
            htmlFor={uploadId}
            className={`inline-block cursor-pointer text-lg text-sky-400 ${
              isBusy ? 'cursor-not-allowed opacity-60' : ''
            }`}
          >
            {isLoadingFile ? (
              <span className="text-slate-200">Loading PDF pages…</span>
            ) : file ? (
              <span>
                <strong className="font-semibold text-slate-50">{file.name}</strong>{' '}
                <span className="text-slate-300">
                  ({formatBytes(file.size)} · {numPages} pages loaded)
                </span>
              </span>
            ) : (
              <span>Drop your dark-background PDF here or click to browse</span>
            )}
          </label>
        </section>

        {/* Polite status announcer for screen readers */}
        <div role="status" aria-live="polite" className="visually-hidden">
          {statusMessage}
        </div>

        {error && (
          <div
            id={errorId}
            role="alert"
            className="rounded-lg border border-red-500 bg-red-500/15 px-4 py-3 text-red-300"
          >
            {error}
          </div>
        )}

        {/* Batch & DPI Configuration */}
        {pdfDoc && (
          <section className="rounded-xl border border-slate-700 bg-slate-800 p-6">
            <h2 className="sr-only">Conversion Settings</h2>
            <form onSubmit={handleConvert} noValidate>
              <fieldset className="mb-5">
                <legend className="mb-2 block text-sm text-slate-400">
                  Quick 100-Page Batches (FR-1):
                </legend>
                <div className="flex flex-wrap gap-2">
                  {batchPresets.map((b) => {
                    const isActive = startPage === b.start && endPage === b.end;
                    return (
                      <button
                        key={b.start}
                        type="button"
                        disabled={isBusy}
                        onClick={() => {
                          setStartPage(b.start);
                          setEndPage(b.end);
                          setError('');
                        }}
                        className={`min-h-10 cursor-pointer rounded-md border px-3 py-1.5 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 disabled:cursor-not-allowed disabled:opacity-50 ${
                          isActive
                            ? 'border-sky-400 bg-sky-400/15 font-semibold text-sky-400'
                            : 'border-slate-700 bg-slate-900 text-slate-50 hover:border-slate-500'
                        }`}
                      >
                        {b.start}–{b.end}
                      </button>
                    );
                  })}
                </div>
              </fieldset>

              <div className="mb-5 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="flex flex-col gap-1.5">
                  <label htmlFor={startPageId} className="text-sm text-slate-400">
                    Start Page
                  </label>
                  <input
                    id={startPageId}
                    name="startPage"
                    type="number"
                    min={1}
                    max={numPages}
                    required
                    value={startPage}
                    disabled={isBusy}
                    aria-invalid={hasRangeError ? 'true' : undefined}
                    aria-describedby={hasRangeError ? errorId : undefined}
                    onChange={(e) => {
                      setStartPage(Number(e.target.value));
                      if (hasRangeError) setError('');
                    }}
                    className="min-h-12 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-base text-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 disabled:opacity-50"
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <label htmlFor={endPageId} className="text-sm text-slate-400">
                    End Page
                  </label>
                  <input
                    id={endPageId}
                    name="endPage"
                    type="number"
                    min={1}
                    max={numPages}
                    required
                    value={endPage}
                    disabled={isBusy}
                    aria-invalid={hasRangeError ? 'true' : undefined}
                    aria-describedby={hasRangeError ? errorId : undefined}
                    onChange={(e) => {
                      setEndPage(Number(e.target.value));
                      if (hasRangeError) setError('');
                    }}
                    className="min-h-12 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-base text-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 disabled:opacity-50"
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <label htmlFor={dpiId} className="text-sm text-slate-400">
                    Render DPI (FR-2)
                  </label>
                  <select
                    id={dpiId}
                    name="dpi"
                    value={dpi}
                    disabled={isBusy}
                    onChange={(e) => setDpi(Number(e.target.value))}
                    className="min-h-12 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-base text-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 disabled:opacity-50"
                  >
                    <option value={72}>72 DPI (1280×720 px - Fast)</option>
                    <option value={108}>108 DPI (1920×1080 px - SRS Spec)</option>
                    <option value={144}>144 DPI (2560×1440 px - Ultra)</option>
                  </select>
                </div>

                <div className="flex flex-col gap-1.5">
                  <label htmlFor={pageSizeId} className="text-sm text-slate-400">
                    Output Page Geometry
                  </label>
                  <select
                    id={pageSizeId}
                    name="pageSizeMode"
                    value={pageSizeMode}
                    disabled={isBusy}
                    onChange={(e) => setPageSizeMode(e.target.value as PageSizeMode)}
                    className="min-h-12 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-base text-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 disabled:opacity-50"
                  >
                    <option value="srs-1280x720">1280 × 720 pt (SRS Spec)</option>
                    <option value="match-source">Match Source Aspect Ratio</option>
                  </select>
                </div>
              </div>

              <div className="flex flex-col gap-3 sm:flex-row">
                {!isProcessing ? (
                  <>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => {
                        void handlePreviewFirstPage();
                      }}
                      className="min-h-12 cursor-pointer rounded-lg border border-slate-600 bg-slate-900 px-5 py-3 text-base font-medium text-slate-100 transition-colors hover:border-sky-400 hover:text-sky-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
                    >
                      {isPreviewing ? 'Rendering Preview…' : `Preview Page ${startPage}`}
                    </button>
                    <button
                      type="submit"
                      disabled={isBusy}
                      className="min-h-12 flex-1 cursor-pointer rounded-lg bg-sky-400 px-4 py-3 text-base font-semibold text-slate-900 transition-colors hover:bg-sky-600 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      Convert &amp; Download Pages {startPage}–{endPage}
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={handleCancel}
                    className="min-h-12 w-full cursor-pointer rounded-lg bg-red-500 px-4 py-3 text-base font-semibold text-white transition-colors hover:bg-red-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-400"
                  >
                    Cancel Processing
                  </button>
                )}
              </div>
            </form>

            {/* Progress Bar + Telemetry */}
            {progress && (
              <div className="mt-5">
                <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-2 text-sm">
                  <label htmlFor={progressId}>
                    Processing Page <strong>{progress.currentPage}</strong> (
                    {progress.completed} / {progress.total})
                  </label>
                  <div className="flex items-center gap-3 text-xs text-slate-400">
                    {progress.pagesPerSec > 0 && (
                      <span>{progress.pagesPerSec.toFixed(1)} pages/s</span>
                    )}
                    {progress.etaMs !== null && progress.etaMs > 0 && (
                      <span>ETA {formatDuration(progress.etaMs)}</span>
                    )}
                    <span className="text-sm font-semibold text-slate-100">
                      {progress.percent}%
                    </span>
                  </div>
                </div>
                <progress
                  id={progressId}
                  max={progress.total}
                  value={progress.completed}
                  className="pdf-progress block h-2.5 w-full"
                />
              </div>
            )}

            {/* Completed Export Summary */}
            {exportSummary && !isProcessing && (
              <div className="mt-5 flex flex-col justify-between gap-4 rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-4 sm:flex-row sm:items-center">
                <div className="space-y-0.5 text-sm">
                  <p className="font-semibold text-emerald-300">
                    Export Ready: {exportSummary.filename}
                  </p>
                  <p className="text-slate-300">
                    {exportSummary.pageCount} pages · {formatBytes(exportSummary.byteSize)} ·{' '}
                    Completed in {formatDuration(exportSummary.elapsedMs)}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      triggerDownload(exportSummary.downloadUrl, exportSummary.filename)
                    }
                    className="min-h-10 cursor-pointer rounded-md bg-emerald-500 px-3.5 py-2 text-sm font-semibold text-slate-950 transition-colors hover:bg-emerald-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400"
                  >
                    Download Again
                  </button>
                  {exportSummary.endPage < numPages && (
                    <button
                      type="button"
                      onClick={handleSelectNextBatch}
                      className="min-h-10 cursor-pointer rounded-md border border-slate-600 bg-slate-900 px-3.5 py-2 text-sm font-medium text-slate-100 transition-colors hover:border-sky-400 hover:text-sky-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400"
                    >
                      Next Batch ({exportSummary.endPage + 1}–
                      {Math.min(exportSummary.endPage + 100, numPages)})
                    </button>
                  )}
                </div>
              </div>
            )}
          </section>
        )}

        {/* Before / After Live Inspection */}
        {preview && <PreviewComparison preview={preview} />}
      </main>
    </div>
  );
}
