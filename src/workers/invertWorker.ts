import { createInvertScratch, invertRgbaToGrayscalePng } from './invertPixels.ts';

export interface InvertWorkerRequest {
  rgbaBuffer: ArrayBuffer;
  width: number;
  height: number;
  pageNum: number;
}

export interface InvertWorkerResponse {
  pngBuffer: ArrayBuffer;
  pageNum: number;
}

// Reused across all pages in this worker lifetime to eliminate per-page typed array churn
const scratch = createInvertScratch();

self.onmessage = ({ data }: MessageEvent<InvertWorkerRequest>) => {
  const { rgbaBuffer, width, height, pageNum } = data;
  const pngBytes = invertRgbaToGrayscalePng(rgbaBuffer, width, height, scratch);

  // Copy into a dedicated ArrayBuffer for zero-copy transfer back to the main thread
  const transferBuffer = pngBytes.slice().buffer;
  const response: InvertWorkerResponse = { pngBuffer: transferBuffer, pageNum };
  self.postMessage(response, [transferBuffer]);
};
