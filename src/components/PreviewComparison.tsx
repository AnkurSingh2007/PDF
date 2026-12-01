import { useId, useState, type CSSProperties } from 'react';
import type { ConversionPreview } from '../utils/pdfPipeline.ts';

type PreviewMode = 'side-by-side' | 'split';

interface PreviewComparisonProps {
  preview: ConversionPreview;
}

export function PreviewComparison({ preview }: PreviewComparisonProps) {
  const [mode, setMode] = useState<PreviewMode>('side-by-side');
  const [splitPercent, setSplitPercent] = useState(50);
  const sliderId = useId();

  const sliderStyle = {
    '--attr-min': '0',
    '--attr-max': '100',
    '--control-value': String(splitPercent),
  } as CSSProperties;

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-semibold">
          Page {preview.pageNum} Verification Preview
        </h2>

        <div
          role="group"
          aria-label="Preview layout mode"
          className="inline-flex rounded-lg border border-slate-700 bg-slate-800 p-1"
        >
          <button
            type="button"
            aria-pressed={mode === 'side-by-side'}
            onClick={() => setMode('side-by-side')}
            className={`min-h-9 cursor-pointer rounded-md px-3 py-1 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 ${
              mode === 'side-by-side'
                ? 'bg-sky-400 font-semibold text-slate-900'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            Side by Side
          </button>
          <button
            type="button"
            aria-pressed={mode === 'split'}
            onClick={() => setMode('split')}
            className={`min-h-9 cursor-pointer rounded-md px-3 py-1 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 ${
              mode === 'split'
                ? 'bg-sky-400 font-semibold text-slate-900'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            Split Slider
          </button>
        </div>
      </div>

      {mode === 'side-by-side' ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <figure className="rounded-xl border border-slate-700 bg-slate-800 p-3">
            <figcaption className="mb-2 text-sm text-slate-400">
              Original Dark Slide
            </figcaption>
            <img
              src={preview.originalUrl}
              alt={`Original dark slide for page ${preview.pageNum}`}
              className="block w-full rounded-md"
            />
          </figure>
          <figure className="rounded-xl border border-slate-700 bg-slate-800 p-3">
            <figcaption className="mb-2 text-sm text-slate-400">
              Inverted Print-Ready Grayscale (#FFFFFF BG)
            </figcaption>
            <img
              src={preview.invertedUrl}
              alt={`Inverted print-ready grayscale slide for page ${preview.pageNum}`}
              className="block w-full rounded-md"
            />
          </figure>
        </div>
      ) : (
        <div className="rounded-xl border border-slate-700 bg-slate-800 p-4">
          <div className="relative overflow-hidden rounded-lg border border-slate-700">
            <img
              src={preview.invertedUrl}
              alt={`Inverted print-ready grayscale slide for page ${preview.pageNum}`}
              className="block w-full select-none"
            />
            <img
              src={preview.originalUrl}
              alt={`Original dark slide for page ${preview.pageNum}`}
              style={{ clipPath: `inset(0 ${100 - splitPercent}% 0 0)` }}
              className="pointer-events-none absolute inset-0 h-full w-full object-cover select-none"
            />
            <div
              aria-hidden="true"
              style={{ left: `${splitPercent}%` }}
              className="pointer-events-none absolute inset-y-0 w-0.5 bg-sky-400 shadow-[0_0_8px_rgba(56,189,248,0.85)]"
            />
            <span className="pointer-events-none absolute top-2.5 left-2.5 rounded bg-slate-900/80 px-2 py-0.5 text-xs font-medium text-slate-100">
              Original ({splitPercent}%)
            </span>
            <span className="pointer-events-none absolute top-2.5 right-2.5 rounded bg-slate-900/80 px-2 py-0.5 text-xs font-medium text-sky-300">
              Inverted ({100 - splitPercent}%)
            </span>
          </div>

          <div className="mt-3">
            <div className="flex items-center justify-between text-sm text-slate-300">
              <label htmlFor={sliderId}>Comparison Split Position</label>
              <span className="font-mono text-xs text-slate-400">
                {splitPercent}% Original / {100 - splitPercent}% Inverted
              </span>
            </div>
            <input
              id={sliderId}
              type="range"
              min={0}
              max={100}
              step={1}
              value={splitPercent}
              aria-valuetext={`${splitPercent}% original, ${100 - splitPercent}% inverted`}
              style={sliderStyle}
              onChange={(e) => setSplitPercent(Number(e.target.value))}
              className="split-range"
            />
          </div>
        </div>
      )}
    </section>
  );
}
