export interface BatchPreset {
  start: number;
  end: number;
}

/**
 * Generates SRS FR-1 compliant filename.
 */
export function buildOutputFilename(
  originalFilename: string,
  startPage: number,
  endPage: number
): string {
  const baseName = originalFilename
    .replace(/\.pdf$/i, '')
    .replace(/__Class_Notes-merge\[\d+\]/i, '')
    .trim();
  return `${baseName}_Pages_${startPage}-${endPage}_Inverted-v3.pdf`;
}

/**
 * Generates 100-page batch presets (1-100, 101-200, ..., clamped to numPages).
 */
export function generateBatchPresets(numPages: number, batchSize = 100): BatchPreset[] {
  if (numPages <= 0 || batchSize <= 0) {
    return [];
  }

  const presets: BatchPreset[] = [];
  for (let start = 1; start <= numPages; start += batchSize) {
    presets.push({
      start,
      end: Math.min(start + batchSize - 1, numPages),
    });
  }
  return presets;
}

/**
 * Validates that startPage and endPage form a valid 1-based inclusive range within numPages.
 */
export function validatePageRange(
  startPage: number,
  endPage: number,
  numPages: number
): string | null {
  if (
    !Number.isInteger(startPage) ||
    !Number.isInteger(endPage) ||
    startPage < 1 ||
    endPage > numPages ||
    startPage > endPage
  ) {
    return `Invalid page range. Enter values between 1 and ${numPages}.`;
  }
  return null;
}

/**
 * Formats byte counts into readable KB / MB strings.
 */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

/**
 * Formats milliseconds into a compact human-readable duration (e.g. "12.4s" or "1m 14s").
 */
export function formatDuration(ms: number): string {
  const totalSeconds = Math.max(0, ms / 1000);
  if (totalSeconds < 60) {
    return `${totalSeconds.toFixed(1)}s`;
  }
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = Math.round(totalSeconds % 60);
  return `${minutes}m ${seconds}s`;
}
