import type { MediaMetadata, ScanProgress, VisualQualityMetrics, WorkspaceFile } from '../types';
import { getExtension, getFileCategory, isJunkOrTempFile, normalizeWindowsFolder } from './fileEngine';
import {
  extractFlacVorbisTags,
  extractJpegExif,
  extractMp3Id3,
  extractMp4AudioTags,
  extractPdfTextSnippet,
} from './mediaMetadata';
import { classifyVisualQuality } from './visualAnalysis';

export interface WindowsFsSupport {
  supportsDirectoryPicker: boolean;
  supportsWebCrypto: boolean;
}

export interface FileSystemDirectoryHandleLike {
  kind: 'directory';
  name: string;
  values: () => AsyncIterable<FileSystemHandleLike>;
  getDirectoryHandle: (name: string, options?: { create?: boolean }) => Promise<FileSystemDirectoryHandleLike>;
  getFileHandle: (name: string, options?: { create?: boolean }) => Promise<FileSystemFileHandleLike>;
  removeEntry: (name: string, options?: { recursive?: boolean }) => Promise<void>;
}

export interface FileSystemFileHandleLike {
  kind: 'file';
  name: string;
  getFile: () => Promise<File>;
  createWritable: () => Promise<{ write: (data: Blob | ArrayBuffer | Uint8Array) => Promise<void>; close: () => Promise<void> }>;
  move?: (dir: FileSystemDirectoryHandleLike, name?: string) => Promise<void>;
}

export type FileSystemHandleLike = FileSystemDirectoryHandleLike | FileSystemFileHandleLike;

export function checkWindowsFsSupport(): WindowsFsSupport {
  return {
    supportsDirectoryPicker: typeof window !== 'undefined' && 'showDirectoryPicker' in window,
    supportsWebCrypto: typeof crypto !== 'undefined' && Boolean(crypto.subtle),
  };
}

export async function computeSha256(file: File): Promise<string> {
  if (typeof crypto === 'undefined' || !crypto.subtle) {
    return `size-${file.size}-${file.lastModified}`;
  }
  let buffer: ArrayBuffer;
  if (file.size > 80 * 1024 * 1024) {
    const head = await file.slice(0, 2 * 1024 * 1024).arrayBuffer();
    const tail = await file.slice(file.size - 2 * 1024 * 1024).arrayBuffer();
    const sizeBytes = new Uint8Array(8);
    new DataView(sizeBytes.buffer).setBigUint64(0, BigInt(file.size));
    const combined = new Uint8Array(head.byteLength + tail.byteLength + 8);
    combined.set(new Uint8Array(head), 0);
    combined.set(new Uint8Array(tail), head.byteLength);
    combined.set(sizeBytes, head.byteLength + tail.byteLength);
    buffer = combined.buffer;
  } else {
    buffer = await file.arrayBuffer();
  }
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function computeDHashFromCanvas(canvas: HTMLCanvasElement): string | undefined {
  try {
    const tiny = document.createElement('canvas');
    tiny.width = 9;
    tiny.height = 8;
    const tCtx = tiny.getContext('2d');
    if (!tCtx) return undefined;
    tCtx.drawImage(canvas, 0, 0, 9, 8);
    const data = tCtx.getImageData(0, 0, 9, 8).data;
    let bits = '';
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 8; x++) {
        const idxA = (y * 9 + x) * 4;
        const idxB = (y * 9 + x + 1) * 4;
        const grayA = data[idxA] * 0.299 + data[idxA + 1] * 0.587 + data[idxA + 2] * 0.114;
        const grayB = data[idxB] * 0.299 + data[idxB + 1] * 0.587 + data[idxB + 2] * 0.114;
        bits += grayA > grayB ? '1' : '0';
      }
    }
    let hex = '';
    for (let i = 0; i < 64; i += 4) {
      hex += parseInt(bits.slice(i, i + 4), 2).toString(16);
    }
    return hex;
  } catch {
    return undefined;
  }
}

function extractLumaSample(canvas: HTMLCanvasElement, size = 64): Uint8Array | undefined {
  try {
    const sample = document.createElement('canvas');
    sample.width = size;
    sample.height = size;
    const ctx = sample.getContext('2d');
    if (!ctx) return undefined;
    ctx.drawImage(canvas, 0, 0, size, size);
    const rgba = ctx.getImageData(0, 0, size, size).data;
    const luma = new Uint8Array(size * size);
    for (let i = 0; i < luma.length; i++) {
      const base = i * 4;
      luma[i] = Math.round(rgba[base] * 0.299 + rgba[base + 1] * 0.587 + rgba[base + 2] * 0.114);
    }
    return luma;
  } catch {
    return undefined;
  }
}

async function computeImageVisualMetrics(
  objectUrl: string,
  filename: string,
  extension: string,
  hasCameraExif: boolean
): Promise<{ dHash?: string; width?: number; height?: number; visualQuality?: VisualQualityMetrics }> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = 64;
        canvas.height = 64;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve({ width: img.naturalWidth, height: img.naturalHeight });
          return;
        }
        ctx.drawImage(img, 0, 0, 64, 64);
        const luma = extractLumaSample(canvas, 64);
        const visualQuality = classifyVisualQuality({
          filename,
          extension,
          luma,
          sampleWidth: 64,
          sampleHeight: 64,
          width: img.naturalWidth,
          height: img.naturalHeight,
          hasCameraExif,
        });
        resolve({
          dHash: computeDHashFromCanvas(canvas),
          width: img.naturalWidth,
          height: img.naturalHeight,
          visualQuality,
        });
      } catch {
        resolve({ width: img.naturalWidth, height: img.naturalHeight });
      }
    };
    img.onerror = () => resolve({});
    img.src = objectUrl;
  });
}

async function extractVideoKeyframe(file: File): Promise<{
  thumbnailUrl?: string;
  dHash?: string;
  width?: number;
  height?: number;
  durationSec?: number;
  visualQuality?: VisualQualityMetrics;
}> {
  return new Promise((resolve) => {
    const videoUrl = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'metadata';

    let settled = false;
    const finish = (res: {
      thumbnailUrl?: string;
      dHash?: string;
      width?: number;
      height?: number;
      durationSec?: number;
      visualQuality?: VisualQualityMetrics;
    }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      video.pause();
      video.removeAttribute('src');
      video.load();
      URL.revokeObjectURL(videoUrl);
      resolve(res);
    };

    const timer = setTimeout(() => finish({}), 5000);

    video.onloadedmetadata = () => {
      const seekTime =
        Number.isFinite(video.duration) && video.duration > 0
          ? Math.min(1.5, video.duration * 0.25)
          : 0;
      video.currentTime = seekTime;
    };

    video.onseeked = () => {
      try {
        const vw = video.videoWidth || 320;
        const vh = video.videoHeight || 180;
        const scale = Math.min(1, 480 / Math.max(vw, vh));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(vw * scale));
        canvas.height = Math.max(1, Math.round(vh * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          finish({ width: vw, height: vh, durationSec: Math.round(video.duration || 0) });
          return;
        }
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const thumbnailUrl = canvas.toDataURL('image/jpeg', 0.78);
        const dHash = computeDHashFromCanvas(canvas);
        const luma = extractLumaSample(canvas, 64);
        const visualQuality = classifyVisualQuality({
          filename: file.name,
          extension: getExtension(file.name),
          luma,
          sampleWidth: 64,
          sampleHeight: 64,
          width: video.videoWidth || undefined,
          height: video.videoHeight || undefined,
          hasCameraExif: false,
        });
        finish({
          thumbnailUrl,
          dHash,
          width: video.videoWidth || undefined,
          height: video.videoHeight || undefined,
          durationSec: Number.isFinite(video.duration) ? Math.round(video.duration) : undefined,
          visualQuality,
        });
      } catch {
        finish({
          width: video.videoWidth || undefined,
          height: video.videoHeight || undefined,
          durationSec: Number.isFinite(video.duration) ? Math.round(video.duration) : undefined,
        });
      }
    };

    video.onerror = () => finish({});
    video.src = videoUrl;
  });
}

async function extractAudioDuration(file: File): Promise<number | undefined> {
  return new Promise((resolve) => {
    const audioUrl = URL.createObjectURL(file);
    const audio = new Audio();
    audio.preload = 'metadata';
    const done = (dur?: number) => {
      clearTimeout(timer);
      audio.src = '';
      URL.revokeObjectURL(audioUrl);
      resolve(dur);
    };
    const timer = setTimeout(() => done(undefined), 2500);
    audio.onloadedmetadata = () => {
      done(Number.isFinite(audio.duration) ? Math.round(audio.duration) : undefined);
    };
    audio.onerror = () => done(undefined);
    audio.src = audioUrl;
  });
}

async function extractBinaryMediaMetadata(
  file: File,
  extension: string
): Promise<MediaMetadata | undefined> {
  try {
    if (extension === 'jpg' || extension === 'jpeg') {
      const slice = await file.slice(0, 128 * 1024).arrayBuffer();
      return extractJpegExif(new Uint8Array(slice));
    }
    if (extension === 'mp3') {
      const head = new Uint8Array(await file.slice(0, 256 * 1024).arrayBuffer());
      const tail =
        file.size >= 128
          ? new Uint8Array(await file.slice(file.size - 128).arrayBuffer())
          : undefined;
      return extractMp3Id3(head, tail);
    }
    if (extension === 'flac') {
      const head = new Uint8Array(await file.slice(0, 128 * 1024).arrayBuffer());
      return extractFlacVorbisTags(head);
    }
    if (extension === 'm4a' || extension === 'mp4') {
      const head = new Uint8Array(await file.slice(0, 256 * 1024).arrayBuffer());
      return extractMp4AudioTags(head);
    }
  } catch {
    return undefined;
  }
  return undefined;
}

async function readTextSnippet(file: File): Promise<string | undefined> {
  const ext = getExtension(file.name);
  if (ext === 'pdf') {
    try {
      const slice = new Uint8Array(await file.slice(0, 512 * 1024).arrayBuffer());
      return extractPdfTextSnippet(slice);
    } catch {
      return undefined;
    }
  }
  if (!['txt', 'md', 'csv', 'json', 'log', 'py', 'ts', 'tsx', 'js', 'html', 'css', 'xml', 'srt', 'ass'].includes(ext)) {
    return undefined;
  }
  try {
    const slice = file.slice(0, 2000);
    return await slice.text();
  } catch {
    return undefined;
  }
}

export async function processFileToWorkspaceItem(
  file: File,
  relativePath: string,
  source: 'windows_fs' | 'upload',
  index: number,
  rootOptions?: { sourceRoot?: 'primary' | 'secondary'; sourceFolderName?: string }
): Promise<WorkspaceFile> {
  const cleanRel = relativePath.replace(/\\/g, '/').replace(/^\/+/, '');
  const parts = cleanRel.split('/');
  const folder = parts.length > 1 ? parts.slice(0, -1).join('/') : '';
  const extension = getExtension(file.name);
  const category = getFileCategory(file.name);
  const sha256 = await computeSha256(file);

  let thumbnailUrl: string | undefined;
  let mediaUrl: string | undefined;
  let dHash: string | undefined;
  let width: number | undefined;
  let height: number | undefined;
  let durationSec: number | undefined;
  let textSnippet: string | undefined;
  let visualQuality: VisualQualityMetrics | undefined;
  const mediaMeta = await extractBinaryMediaMetadata(file, extension);
  const hasCameraExif = Boolean(mediaMeta?.cameraMake || mediaMeta?.cameraModel || mediaMeta?.dateTaken);

  if (category === 'Imágenes' && file.type.startsWith('image/')) {
    thumbnailUrl = URL.createObjectURL(file);
    mediaUrl = thumbnailUrl;
    const visual = await computeImageVisualMetrics(thumbnailUrl, file.name, extension, hasCameraExif);
    dHash = visual.dHash;
    width = visual.width;
    height = visual.height;
    visualQuality = visual.visualQuality;
  } else if (category === 'Videos' && (file.type.startsWith('video/') || ['mp4', 'mkv', 'webm', 'mov', 'avi'].includes(extension))) {
    mediaUrl = URL.createObjectURL(file);
    const vf = await extractVideoKeyframe(file);
    thumbnailUrl = vf.thumbnailUrl;
    dHash = vf.dHash;
    width = vf.width;
    height = vf.height;
    durationSec = vf.durationSec;
    visualQuality = vf.visualQuality;
  } else if (category === 'Audio' && (file.type.startsWith('audio/') || ['mp3', 'wav', 'ogg', 'm4a', 'flac', 'aac', 'opus'].includes(extension))) {
    mediaUrl = URL.createObjectURL(file);
    durationSec = await extractAudioDuration(file);
  } else {
    textSnippet = await readTextSnippet(file);
  }

  return {
    id: `local-${Date.now()}-${index}-${sha256.slice(0, 6)}`,
    name: file.name,
    relativePath: cleanRel,
    folder,
    extension,
    mimeType: file.type || 'application/octet-stream',
    category,
    sizeBytes: file.size,
    lastModified: new Date(file.lastModified).toISOString(),
    sha256,
    dHash,
    width,
    height,
    durationSec,
    thumbnailUrl,
    mediaUrl,
    textSnippet,
    mediaMeta,
    visualQuality,
    isJunk: isJunkOrTempFile(file.name, file.size),
    source,
    sourceRoot: rootOptions?.sourceRoot ?? 'primary',
    sourceFolderName: rootOptions?.sourceFolderName,
  };
}

const MAX_SCAN_FILES = 5000;

async function collectFilesFromDirectory(
  dirHandle: FileSystemDirectoryHandleLike,
  prefix: string,
  out: Array<{ file: File; relativePath: string }>,
  maxFiles = MAX_SCAN_FILES,
  onProgress?: (p: ScanProgress) => void
): Promise<void> {
  if (out.length >= maxFiles) return;
  for await (const entry of dirHandle.values()) {
    if (out.length >= maxFiles) break;
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.kind === 'file') {
      try {
        const f = await entry.getFile();
        out.push({ file: f, relativePath: rel });
        if (onProgress && (out.length === 1 || out.length % 10 === 0)) {
          onProgress({ scanned: out.length, currentName: entry.name });
        }
      } catch {
        // skip unreadable system file
      }
    } else if (entry.kind === 'directory') {
      if (['node_modules', '.git', '$RECYCLE.BIN', 'System Volume Information', '_Cuarentena_OrdenaIA'].includes(entry.name)) {
        continue;
      }
      await collectFilesFromDirectory(entry, rel, out, maxFiles, onProgress);
    }
  }
}

export async function scanExistingDirectoryHandle(
  dirHandle: FileSystemDirectoryHandleLike,
  onProgress?: (p: ScanProgress) => void,
  maxFiles = MAX_SCAN_FILES,
  rootOptions?: { sourceRoot?: 'primary' | 'secondary' }
): Promise<{
  folderName: string;
  files: WorkspaceFile[];
  handle: FileSystemDirectoryHandleLike;
}> {
  const collected: Array<{ file: File; relativePath: string }> = [];
  await collectFilesFromDirectory(dirHandle, '', collected, maxFiles, onProgress);

  const items: WorkspaceFile[] = [];
  const total = collected.length;
  for (let i = 0; i < total; i++) {
    const entry = collected[i];
    if (onProgress && (i === 0 || i === total - 1 || (i + 1) % 3 === 0)) {
      onProgress({ scanned: i + 1, total, currentName: entry.file.name });
    }
    items.push(
      await processFileToWorkspaceItem(entry.file, entry.relativePath, 'windows_fs', i, {
        sourceRoot: rootOptions?.sourceRoot ?? 'primary',
        sourceFolderName: dirHandle.name,
      })
    );
  }
  return {
    folderName: dirHandle.name,
    files: items,
    handle: dirHandle,
  };
}

export async function pickWindowsDirectory(
  onProgress?: (p: ScanProgress) => void,
  rootOptions?: { sourceRoot?: 'primary' | 'secondary' }
): Promise<{
  folderName: string;
  files: WorkspaceFile[];
  handle: FileSystemDirectoryHandleLike;
}> {
  const picker = (window as unknown as { showDirectoryPicker?: (opts: { mode: string }) => Promise<FileSystemDirectoryHandleLike> })
    .showDirectoryPicker;
  if (!picker) {
    throw new Error('Tu navegador no permite acceso directo a carpetas de Windows. Usa el botón "Cargar carpeta".');
  }
  const dirHandle = await picker({ mode: 'readwrite' });
  return scanExistingDirectoryHandle(dirHandle, onProgress, MAX_SCAN_FILES, rootOptions);
}

/** Quick lightweight count/fingerprint check for automatic folder watching. */
export async function fingerprintDirectoryHandle(
  dirHandle: FileSystemDirectoryHandleLike,
  maxEntries = 1200
): Promise<string> {
  const entries: string[] = [];
  const walk = async (dir: FileSystemDirectoryHandleLike, prefix: string) => {
    if (entries.length >= maxEntries) return;
    for await (const entry of dir.values()) {
      if (entries.length >= maxEntries) break;
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.kind === 'file') {
        entries.push(`f:${rel}`);
      } else if (entry.kind === 'directory') {
        if (['node_modules', '.git', '$RECYCLE.BIN', 'System Volume Information', '_Cuarentena_OrdenaIA'].includes(entry.name)) {
          continue;
        }
        await walk(entry, rel);
      }
    }
  };
  await walk(dirHandle, '');
  entries.sort();
  return `${entries.length}:${entries.slice(0, 60).join('|')}`;
}

// --- Real Windows Disk Operations via File System Access API ---

async function resolveDirectoryHandle(
  root: FileSystemDirectoryHandleLike,
  relativeFolder: string,
  create: boolean
): Promise<FileSystemDirectoryHandleLike> {
  const clean = normalizeWindowsFolder(relativeFolder);
  if (!clean) return root;
  const parts = clean.split('/');
  let current = root;
  for (const part of parts) {
    current = await current.getDirectoryHandle(part, { create });
  }
  return current;
}

function splitRelativePath(relPath: string): { folder: string; name: string } {
  const clean = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
  const idx = clean.lastIndexOf('/');
  if (idx < 0) return { folder: '', name: clean };
  return { folder: clean.slice(0, idx), name: clean.slice(idx + 1) };
}

export async function moveFileOnDisk(
  root: FileSystemDirectoryHandleLike,
  srcRelPath: string,
  dstFolder: string,
  dstFilename: string
): Promise<string> {
  const { folder: srcFolder, name: srcName } = splitRelativePath(srcRelPath);
  const cleanDstFolder = normalizeWindowsFolder(dstFolder);
  if (srcFolder === cleanDstFolder && srcName === dstFilename) {
    return srcRelPath;
  }

  const srcDir = await resolveDirectoryHandle(root, srcFolder, false);
  const srcFileHandle = await srcDir.getFileHandle(srcName, { create: false });
  const dstDir = await resolveDirectoryHandle(root, cleanDstFolder, true);

  if (typeof srcFileHandle.move === 'function') {
    await srcFileHandle.move(dstDir, dstFilename);
  } else {
    // Fallback for browsers without FileSystemHandle.move(): copy bytes then remove source
    const fileData = await srcFileHandle.getFile();
    const dstFileHandle = await dstDir.getFileHandle(dstFilename, { create: true });
    const writable = await dstFileHandle.createWritable();
    await writable.write(fileData);
    await writable.close();
    await srcDir.removeEntry(srcName);
  }

  return cleanDstFolder ? `${cleanDstFolder}/${dstFilename}` : dstFilename;
}

export async function moveFileAcrossRoots(
  srcRoot: FileSystemDirectoryHandleLike,
  srcRelPath: string,
  dstRoot: FileSystemDirectoryHandleLike,
  dstFolder: string,
  dstFilename: string
): Promise<string> {
  if (srcRoot === dstRoot) {
    return moveFileOnDisk(srcRoot, srcRelPath, dstFolder, dstFilename);
  }
  const { folder: srcFolder, name: srcName } = splitRelativePath(srcRelPath);
  const cleanDstFolder = normalizeWindowsFolder(dstFolder);
  const srcDir = await resolveDirectoryHandle(srcRoot, srcFolder, false);
  const srcFileHandle = await srcDir.getFileHandle(srcName, { create: false });
  const dstDir = await resolveDirectoryHandle(dstRoot, cleanDstFolder, true);

  const fileData = await srcFileHandle.getFile();
  const dstFileHandle = await dstDir.getFileHandle(dstFilename, { create: true });
  const writable = await dstFileHandle.createWritable();
  await writable.write(fileData);
  await writable.close();
  await srcDir.removeEntry(srcName);

  return cleanDstFolder ? `${cleanDstFolder}/${dstFilename}` : dstFilename;
}

export async function decodeAudioUrlToMono16k(mediaUrl: string): Promise<Float32Array> {
  const response = await fetch(mediaUrl);
  const arrayBuffer = await response.arrayBuffer();
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) {
    throw new Error('Tu navegador no soporta decodificación de audio Web Audio.');
  }
  const ctx = new AudioCtx({ sampleRate: 16000 });
  try {
    const decoded = await ctx.decodeAudioData(arrayBuffer.slice(0));
    const channel = decoded.getChannelData(0);
    if (decoded.sampleRate === 16000) {
      return new Float32Array(channel);
    }
    const targetLen = Math.max(1, Math.round((channel.length * 16000) / decoded.sampleRate));
    const offline = new OfflineAudioContext(1, targetLen, 16000);
    const buffer = offline.createBuffer(1, channel.length, decoded.sampleRate);
    buffer.copyToChannel(new Float32Array(channel), 0);
    const source = offline.createBufferSource();
    source.buffer = buffer;
    source.connect(offline.destination);
    source.start(0);
    const rendered = await offline.startRendering();
    return new Float32Array(rendered.getChannelData(0));
  } finally {
    await ctx.close().catch(() => {});
  }
}

export async function quarantineFileOnDisk(
  root: FileSystemDirectoryHandleLike,
  srcRelPath: string
): Promise<string> {
  const { folder: srcFolder, name: srcName } = splitRelativePath(srcRelPath);
  const dateTag = new Date().toISOString().slice(0, 10);
  const dstFolder = srcFolder
    ? `_Cuarentena_OrdenaIA/${dateTag}/${srcFolder}`
    : `_Cuarentena_OrdenaIA/${dateTag}`;
  return moveFileOnDisk(root, srcRelPath, dstFolder, srcName);
}

export async function deleteFilePermanentlyOnDisk(
  root: FileSystemDirectoryHandleLike,
  relPath: string
): Promise<void> {
  const { folder, name } = splitRelativePath(relPath);
  const dir = await resolveDirectoryHandle(root, folder, false);
  await dir.removeEntry(name);
}

/** Removes a directory on disk only if it currently contains zero entries. */
export async function removeDirectoryIfEmptyOnDisk(
  root: FileSystemDirectoryHandleLike,
  relativeFolder: string
): Promise<boolean> {
  const clean = normalizeWindowsFolder(relativeFolder);
  if (!clean) return false;
  try {
    const targetDir = await resolveDirectoryHandle(root, clean, false);
    for await (const _entry of targetDir.values()) {
      return false; // not empty
    }
    const { folder: parentFolder, name: leafName } = splitRelativePath(clean);
    const parentDir = await resolveDirectoryHandle(root, parentFolder, false);
    await parentDir.removeEntry(leafName, { recursive: false });
    return true;
  } catch {
    return false;
  }
}

export async function imageUrlToCompressedBase64(url: string): Promise<{ base64: string; mimeType: string } | null> {
  try {
    const res = await fetch(url);
    const blob = await res.blob();
    const objectUrl = URL.createObjectURL(blob);
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.crossOrigin = 'anonymous';
      i.onload = () => resolve(i);
      i.onerror = reject;
      i.src = objectUrl;
    });
    const maxDim = 640;
    const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      URL.revokeObjectURL(objectUrl);
      return null;
    }
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.8);
    URL.revokeObjectURL(objectUrl);
    return { base64: dataUrl, mimeType: 'image/jpeg' };
  } catch {
    return null;
  }
}

export function triggerDownload(filename: string, content: string, mimeType = 'text/plain;charset=utf-8'): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
