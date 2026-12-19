import type { VisualQualityMetrics } from '../types';

/**
 * Computes average 3x3 Laplacian edge energy on an 8-bit grayscale grid (row-major).
 * Pure, deterministic math for blur detection without DOM/canvas coupling.
 */
export function computeLaplacianSharpness(luma: Uint8Array, width: number, height: number): number {
  if (width < 3 || height < 3 || luma.length < width * height) {
    return 0;
  }

  let sumAbsLaplacian = 0;
  let count = 0;

  for (let y = 1; y < height - 1; y++) {
    const row = y * width;
    for (let x = 1; x < width - 1; x++) {
      const idx = row + x;
      const lap =
        luma[idx - width] +
        luma[idx + width] +
        luma[idx - 1] +
        luma[idx + 1] -
        4 * luma[idx];
      sumAbsLaplacian += Math.abs(lap);
      count++;
    }
  }

  if (count === 0) return 0;
  const meanEdge = sumAbsLaplacian / count;
  // Normalize roughly into 0..100 scale (typical crisp photo >= 24, blurry <= 11)
  return Math.max(0, Math.min(100, Math.round(meanEdge * 1.45)));
}

const SCREENSHOT_RES_SET = new Set([
  '1920x1080',
  '1366x768',
  '1280x720',
  '1440x900',
  '1536x864',
  '1600x900',
  '2560x1440',
  '2560x1600',
  '2880x1800',
  '3840x2160',
  '1080x1920',
  '1080x2400',
  '1170x2532',
  '1290x2796',
  '750x1334',
]);

export function detectScreenshotHeuristic(params: {
  filename: string;
  extension: string;
  width?: number;
  height?: number;
  hasCameraExif?: boolean;
  flatRunRatio?: number;
}): boolean {
  const lower = params.filename.toLowerCase();
  if (
    /^(screenshot|captura|screen[ _-]?shot|snip|recorte|bandicam|obs|frame_)/i.test(lower) ||
    /captura de pantalla|screenshot/i.test(lower)
  ) {
    return true;
  }

  if (params.hasCameraExif) return false;

  const w = params.width ?? 0;
  const h = params.height ?? 0;
  const ext = params.extension.toLowerCase();
  const resKey = w > 0 && h > 0 ? `${w}x${h}` : '';

  if (ext === 'png' && SCREENSHOT_RES_SET.has(resKey)) {
    return true;
  }

  if (ext === 'png' && (params.flatRunRatio ?? 0) >= 0.45 && w >= 600 && h >= 400) {
    return true;
  }

  return false;
}

export function classifyVisualQuality(params: {
  filename: string;
  extension: string;
  luma?: Uint8Array;
  sampleWidth?: number;
  sampleHeight?: number;
  width?: number;
  height?: number;
  hasCameraExif?: boolean;
}): VisualQualityMetrics {
  const luma = params.luma;
  const sw = params.sampleWidth ?? 0;
  const sh = params.sampleHeight ?? 0;

  let sharpnessScore = 72;
  let flatRunRatio = 0;

  if (luma && sw >= 3 && sh >= 3) {
    sharpnessScore = computeLaplacianSharpness(luma, sw, sh);
    let flatNeighbors = 0;
    let total = 0;
    for (let i = 1; i < luma.length; i++) {
      if (Math.abs(luma[i] - luma[i - 1]) <= 1) flatNeighbors++;
      total++;
    }
    flatRunRatio = total > 0 ? flatNeighbors / total : 0;
  }

  const isScreenshot = detectScreenshotHeuristic({
    filename: params.filename,
    extension: params.extension,
    width: params.width,
    height: params.height,
    hasCameraExif: params.hasCameraExif,
    flatRunRatio,
  });

  // Screenshots often have crisp UI edges or flat solid backgrounds; do not mislabel crisp screenshots as blurry
  const isBlurry = luma && sw >= 3 && sh >= 3 ? !isScreenshot && sharpnessScore < 14 : false;

  const reasons: string[] = [];
  if (isBlurry) reasons.push(`Baja nitidez (${sharpnessScore}/100)`);
  if (isScreenshot) reasons.push('Captura de pantalla detectada');

  return {
    sharpnessScore,
    isBlurry,
    isScreenshot,
    reason: reasons.length > 0 ? reasons.join(' · ') : undefined,
  };
}
