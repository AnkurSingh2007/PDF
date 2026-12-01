import assert from 'node:assert/strict';
import test from 'node:test';
import { decode } from 'fast-png';
import {
  createInvertScratch,
  invertRgbaToGrayscalePng,
} from '../src/workers/invertPixels.ts';

function makeRgba(pixels: Array<[number, number, number, number?]>): ArrayBuffer {
  const arr = new Uint8ClampedArray(pixels.length * 4);
  pixels.forEach(([r, g, b, a = 255], idx) => {
    arr[idx * 4] = r;
    arr[idx * 4 + 1] = g;
    arr[idx * 4 + 2] = b;
    arr[idx * 4 + 3] = a;
  });
  return arr.buffer;
}

test('encodes true 8-bit 1-channel grayscale PNG and inverts dark background to 255', () => {
  const buf = makeRgba([
    [10, 20, 30], // v = 30 < 55 -> out = 255
    [54, 54, 54], // v = 54 < 55 -> out = 255
    [255, 255, 255], // v = 255, s = 0 -> boosted = 255 -> out = 0
    [100, 100, 100], // v = 100, s = 0 -> boosted = 105 -> out = 150
  ]);

  const pngBytes = invertRgbaToGrayscalePng(buf, 2, 2);
  const decoded = decode(pngBytes);

  assert.equal(decoded.width, 2);
  assert.equal(decoded.height, 2);
  assert.equal(decoded.depth, 8);
  assert.equal(decoded.channels, 1);
  assert.deepEqual(Array.from(decoded.data), [255, 255, 0, 150]);
});

test('remaps colored strokes so dark colored ink inverts to <= 115 and applies 2x2 dilation only on color mask', () => {
  const buf = makeRgba([
    [55, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
    [255, 0, 0],
  ]);

  const pngBytes = invertRgbaToGrayscalePng(buf, 2, 2);
  const decoded = decode(pngBytes);

  assert.equal(decoded.data[0], 38);
  assert.equal(decoded.data[1], 255);
  assert.equal(decoded.data[2], 255);
  assert.equal(decoded.data[3], 0);
});

test('isolated dim colored pixel at threshold v=55 inverts to 115', () => {
  const buf = makeRgba([[55, 0, 0]]);
  const decoded = decode(invertRgbaToGrayscalePng(buf, 1, 1));
  assert.equal(decoded.data[0], 115);
});

test('reused InvertScratch produces identical results without stale state across varied dimensions', () => {
  const scratch = createInvertScratch();

  // First pass: colored 2x2 page
  const colored = makeRgba([
    [55, 0, 0],
    [255, 0, 0],
    [0, 255, 0],
    [0, 0, 255],
  ]);
  invertRgbaToGrayscalePng(colored, 2, 2, scratch);

  // Second pass: larger 3x2 neutral/dark page reusing the same scratch
  const neutral = makeRgba([
    [0, 0, 0],
    [100, 100, 100],
    [255, 255, 255],
    [20, 20, 20],
    [200, 200, 200],
    [0, 0, 0],
  ]);
  const decoded = decode(invertRgbaToGrayscalePng(neutral, 3, 2, scratch));

  assert.equal(decoded.width, 3);
  assert.equal(decoded.height, 2);
  assert.deepEqual(Array.from(decoded.data), [255, 150, 0, 255, 45, 255]);
});
