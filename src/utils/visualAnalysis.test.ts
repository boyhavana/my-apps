import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyVisualQuality,
  computeLaplacianSharpness,
  detectScreenshotHeuristic,
} from './visualAnalysis';

test('computeLaplacianSharpness scores crisp high-contrast grids much higher than flat/blurry grids', () => {
  const w = 16;
  const h = 16;
  const flat = new Uint8Array(w * h).fill(128);
  const sharp = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      sharp[y * w + x] = (x + y) % 2 === 0 ? 220 : 30;
    }
  }

  assert.equal(computeLaplacianSharpness(flat, w, h), 0);
  assert.ok(computeLaplacianSharpness(sharp, w, h) >= 80);
});

test('detectScreenshotHeuristic flags Windows/mobile screenshot filenames and 1080p PNGs without EXIF', () => {
  assert.equal(
    detectScreenshotHeuristic({
      filename: 'Screenshot_2025-05-14.png',
      extension: 'png',
      width: 1920,
      height: 1080,
      hasCameraExif: false,
    }),
    true
  );
  assert.equal(
    detectScreenshotHeuristic({
      filename: 'IMG_4421.png',
      extension: 'png',
      width: 1920,
      height: 1080,
      hasCameraExif: false,
    }),
    true
  );
  assert.equal(
    detectScreenshotHeuristic({
      filename: 'DSC_0091.jpg',
      extension: 'jpg',
      width: 1920,
      height: 1080,
      hasCameraExif: true,
    }),
    false
  );
});

test('classifyVisualQuality flags blurry photos without mislabeling crisp screenshots', () => {
  const w = 12;
  const h = 12;
  const blurryLuma = new Uint8Array(w * h);
  for (let i = 0; i < blurryLuma.length; i++) {
    blurryLuma[i] = 100 + (i % 3);
  }

  const blurryRes = classifyVisualQuality({
    filename: 'IMG_borrosa.jpg',
    extension: 'jpg',
    luma: blurryLuma,
    sampleWidth: w,
    sampleHeight: h,
    width: 1280,
    height: 960,
  });
  assert.equal(blurryRes.isBlurry, true);
  assert.equal(blurryRes.isScreenshot, false);

  const shotRes = classifyVisualQuality({
    filename: 'Captura_panel.png',
    extension: 'png',
    luma: blurryLuma,
    sampleWidth: w,
    sampleHeight: h,
    width: 1920,
    height: 1080,
  });
  assert.equal(shotRes.isScreenshot, true);
  assert.equal(shotRes.isBlurry, false);
});
