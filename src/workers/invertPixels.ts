import { encode } from 'fast-png';

/**
 * Reusable typed-array workspace to avoid multi-megabyte allocations per page.
 */
export interface InvertScratch {
  capacity: number;
  colorLayer: Float32Array;
  isColor: Uint8Array;
  outGray: Uint8Array;
}

export function createInvertScratch(initialPixels = 0): InvertScratch {
  return {
    capacity: initialPixels,
    colorLayer: new Float32Array(initialPixels),
    isColor: new Uint8Array(initialPixels),
    outGray: new Uint8Array(initialPixels),
  };
}

function ensureScratchCapacity(scratch: InvertScratch, totalPixels: number): InvertScratch {
  if (scratch.capacity < totalPixels) {
    scratch.capacity = totalPixels;
    scratch.colorLayer = new Float32Array(totalPixels);
    scratch.isColor = new Uint8Array(totalPixels);
    scratch.outGray = new Uint8Array(totalPixels);
  }
  return scratch;
}

// Precomputed 256-entry LUTs for integer v in [0, 255] (bit-exact with float formulas)
const NEUTRAL_OUT_LUT = new Uint8Array(256);
const COLOR_LIFT_LUT = new Float32Array(256);

for (let v = 0; v < 256; v++) {
  if (v < 55) {
    NEUTRAL_OUT_LUT[v] = 255;
    COLOR_LIFT_LUT[v] = 0;
  } else {
    const boosted = v * 1.05;
    const clampedBoost = boosted > 255.0 ? 255 : Math.round(boosted);
    NEUTRAL_OUT_LUT[v] = 255 - clampedBoost;

    const lifted = 140.0 + (v - 55.0) * 0.71875;
    COLOR_LIFT_LUT[v] = lifted > 255.0 ? 255.0 : lifted < 0.0 ? 0.0 : lifted;
  }
}

/**
 * Converts an RGBA pixel buffer into a high-contrast 8-bit grayscale PNG (mode="L").
 * Implements FR-3 (HSV segmentation), FR-4 (2x2 dilation + 0.85 blend), and FR-5 (inversion).
 */
export function invertRgbaToGrayscalePng(
  rgbaBuffer: ArrayBuffer,
  width: number,
  height: number,
  scratch?: InvertScratch
): Uint8Array {
  const rgba = new Uint8ClampedArray(rgbaBuffer);
  const totalPixels = width * height;
  const ws = ensureScratchCapacity(scratch ?? createInvertScratch(totalPixels), totalPixels);
  const { colorLayer, isColor, outGray } = ws;

  let colorCount = 0;

  // FR-3: HSV Pixel Classification (OpenCV scale: S, V in [0, 255])
  for (let i = 0; i < totalPixels; i++) {
    const idx = i * 4;
    const r = rgba[idx];
    const g = rgba[idx + 1];
    const b = rgba[idx + 2];

    const v = r > g ? (r > b ? r : b) : (g > b ? g : b);
    const minVal = r < g ? (r < b ? r : b) : (g < b ? g : b);

    if (v < 55) {
      // 1. Dark Background -> 255 pure white
      isColor[i] = 0;
      colorLayer[i] = 0.0;
      outGray[i] = 255;
      continue;
    }

    const s = ((v - minVal) / v) * 255.0;
    if (s < 55.0) {
      // 2. Neutral / White Strokes -> boost brightness by 1.05 and invert
      isColor[i] = 0;
      colorLayer[i] = 0.0;
      outGray[i] = NEUTRAL_OUT_LUT[v];
    } else {
      // 3. Colored Strokes -> remap upward so dark ink inverts to <= 115
      isColor[i] = 1;
      colorLayer[i] = COLOR_LIFT_LUT[v];
      colorCount++;
    }
  }

  // FR-4 & FR-5: 2x2 Morphological Dilation, Blending, and 8-bit Inversion (skip when no color pixels)
  if (colorCount > 0) {
    for (let y = 0; y < height; y++) {
      const yNext = y + 1 < height ? y + 1 : y;
      const rowOffset = y * width;
      const nextRowOffset = yNext * width;

      for (let x = 0; x < width; x++) {
        const i = rowOffset + x;
        if (!isColor[i]) continue;

        const xNext = x + 1 < width ? x + 1 : x;

        const c00 = colorLayer[i];
        const c10 = colorLayer[rowOffset + xNext];
        const c01 = colorLayer[nextRowOffset + x];
        const c11 = colorLayer[nextRowOffset + xNext];

        let maxDilated = c00;
        if (c10 > maxDilated) maxDilated = c10;
        if (c01 > maxDilated) maxDilated = c01;
        if (c11 > maxDilated) maxDilated = c11;

        const blended = Math.max(c00, 0.85 * maxDilated);
        const clamped = blended > 255.0 ? 255 : blended < 0.0 ? 0 : Math.round(blended);
        outGray[i] = 255 - clamped;
      }
    }
  }

  // FR-5: True 8-bit Grayscale PNG (mode="L")
  const grayView =
    outGray.length === totalPixels ? outGray : outGray.subarray(0, totalPixels);

  return encode({
    width,
    height,
    data: grayView,
    depth: 8,
    channels: 1,
  });
}
