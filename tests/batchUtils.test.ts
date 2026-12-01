import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildOutputFilename,
  formatBytes,
  formatDuration,
  generateBatchPresets,
  validatePageRange,
} from '../src/utils/batchUtils.ts';

test('buildOutputFilename matches SRS FR-1 convention and strips Class_Notes-merge suffix', () => {
  assert.equal(
    buildOutputFilename('Moving_Charges_and_Magnetism_01__Class_Notes-merge[1].pdf', 401, 500),
    'Moving_Charges_and_Magnetism_01_Pages_401-500_Inverted-v3.pdf'
  );
  assert.equal(
    buildOutputFilename('lecture_slides.PDF', 1, 100),
    'lecture_slides_Pages_1-100_Inverted-v3.pdf'
  );
});

test('generateBatchPresets produces 100-page slices clamped to numPages', () => {
  assert.deepEqual(generateBatchPresets(245), [
    { start: 1, end: 100 },
    { start: 101, end: 200 },
    { start: 201, end: 245 },
  ]);
  assert.deepEqual(generateBatchPresets(0), []);
});

test('validatePageRange rejects out-of-bounds, inverted, and non-integer ranges', () => {
  assert.equal(validatePageRange(1, 100, 250), null);
  assert.match(validatePageRange(0, 10, 250) ?? '', /Invalid page range/);
  assert.match(validatePageRange(10, 5, 250) ?? '', /Invalid page range/);
  assert.match(validatePageRange(1, 251, 250) ?? '', /Invalid page range/);
  assert.match(validatePageRange(1.5, 10, 250) ?? '', /Invalid page range/);
});

test('formatBytes and formatDuration produce human-readable strings', () => {
  assert.equal(formatBytes(512), '512 B');
  assert.equal(formatBytes(2048), '2.0 KB');
  assert.equal(formatBytes(3 * 1024 * 1024), '3.00 MB');

  assert.equal(formatDuration(12400), '12.4s');
  assert.equal(formatDuration(75000), '1m 15s');
});
