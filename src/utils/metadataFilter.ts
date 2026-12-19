import type { WorkspaceFile } from '../types';

export type MetadataScope = 'all_with_meta' | 'exif' | 'id3';

export interface MetadataFilterCriteria {
  scope: MetadataScope;
  query: string;
  cameraMake: string;
  cameraModel: string;
  dateFrom: string; // YYYY-MM-DD
  dateTo: string; // YYYY-MM-DD
  artist: string;
  album: string;
  genre: string;
  year: string;
}

export interface MetadataFacets {
  cameraMakes: string[];
  cameraModels: string[];
  artists: string[];
  albums: string[];
  genres: string[];
  years: string[];
  totalWithExif: number;
  totalWithId3: number;
  totalWithAny: number;
}

export interface ExifYearBucket {
  year: string;
  count: number;
  makesSummary: string;
}

export interface Id3GenreBucket {
  genre: string;
  count: number;
  artistsSummary: string;
}

export const DEFAULT_METADATA_FILTER: MetadataFilterCriteria = {
  scope: 'all_with_meta',
  query: '',
  cameraMake: '',
  cameraModel: '',
  dateFrom: '',
  dateTo: '',
  artist: '',
  album: '',
  genre: '',
  year: '',
};

function cleanValue(val: string | undefined): string {
  return typeof val === 'string' ? val.trim() : '';
}

function normalizeForMatch(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

export function extractDateOnly(dateTaken: string | undefined): string {
  const clean = cleanValue(dateTaken);
  const match = clean.match(/^(\d{4})[-:](\d{2})[-:](\d{2})/);
  if (!match) return '';
  return `${match[1]}-${match[2]}-${match[3]}`;
}

export function extractYearFromMeta(
  file: WorkspaceFile,
  scope: MetadataScope = 'all_with_meta'
): string {
  const meta = file.mediaMeta;
  if (!meta) return '';
  if (scope !== 'exif') {
    const id3Year = cleanValue(meta.year);
    const m = id3Year.match(/\b(\d{4})\b/);
    if (m) return m[1];
  }
  if (scope !== 'id3') {
    const exifDate = extractDateOnly(meta.dateTaken);
    if (exifDate) return exifDate.slice(0, 4);
  }
  return '';
}

export function hasExifMetadata(file: WorkspaceFile): boolean {
  const meta = file.mediaMeta;
  if (!meta) return false;
  return Boolean(
    cleanValue(meta.cameraMake) ||
      cleanValue(meta.cameraModel) ||
      cleanValue(meta.dateTaken)
  );
}

export function hasId3Metadata(file: WorkspaceFile): boolean {
  const meta = file.mediaMeta;
  if (!meta) return false;
  return Boolean(
    cleanValue(meta.title) ||
      cleanValue(meta.artist) ||
      cleanValue(meta.album) ||
      cleanValue(meta.genre) ||
      cleanValue(meta.year)
  );
}

export function hasAnyExtractedMetadata(file: WorkspaceFile): boolean {
  return hasExifMetadata(file) || hasId3Metadata(file);
}

export function getActiveMetadataFilterCount(criteria: MetadataFilterCriteria): number {
  let count = 0;
  if (criteria.scope !== 'all_with_meta') count += 1;
  if (criteria.query.trim()) count += 1;
  if (criteria.cameraMake) count += 1;
  if (criteria.cameraModel) count += 1;
  if (criteria.dateFrom) count += 1;
  if (criteria.dateTo) count += 1;
  if (criteria.artist) count += 1;
  if (criteria.album) count += 1;
  if (criteria.genre) count += 1;
  if (criteria.year) count += 1;
  return count;
}

export function getCameraModelsForMake(
  files: WorkspaceFile[],
  cameraMake: string
): string[] {
  const targetMake = normalizeForMatch(cameraMake);
  const models = new Set<string>();
  for (const f of files) {
    if (!hasExifMetadata(f)) continue;
    const make = cleanValue(f.mediaMeta?.cameraMake);
    const model = cleanValue(f.mediaMeta?.cameraModel);
    if (!model) continue;
    if (targetMake && normalizeForMatch(make) !== targetMake) continue;
    models.add(model);
  }
  return Array.from(models).sort((a, b) => a.localeCompare(b, 'es'));
}

export function getAlbumsForArtist(
  files: WorkspaceFile[],
  artist: string
): string[] {
  const targetArtist = normalizeForMatch(artist);
  const albums = new Set<string>();
  for (const f of files) {
    if (!hasId3Metadata(f)) continue;
    const fileArtist = cleanValue(f.mediaMeta?.artist);
    const album = cleanValue(f.mediaMeta?.album);
    if (!album) continue;
    if (targetArtist && normalizeForMatch(fileArtist) !== targetArtist) continue;
    albums.add(album);
  }
  return Array.from(albums).sort((a, b) => a.localeCompare(b, 'es'));
}

export function extractMetadataFacets(
  files: WorkspaceFile[],
  selectedMake = '',
  selectedArtist = '',
  scope: MetadataScope = 'all_with_meta'
): MetadataFacets {
  const makes = new Set<string>();
  const artists = new Set<string>();
  const genres = new Set<string>();
  const years = new Set<string>();
  let totalWithExif = 0;
  let totalWithId3 = 0;
  let totalWithAny = 0;

  for (const f of files) {
    const exif = hasExifMetadata(f);
    const id3 = hasId3Metadata(f);
    if (exif) totalWithExif += 1;
    if (id3) totalWithId3 += 1;
    if (exif || id3) totalWithAny += 1;

    const make = cleanValue(f.mediaMeta?.cameraMake);
    if (make) makes.add(make);

    const artist = cleanValue(f.mediaMeta?.artist);
    if (artist) artists.add(artist);

    const genre = cleanValue(f.mediaMeta?.genre);
    if (genre) genres.add(genre);

    const year = extractYearFromMeta(f, scope);
    if (year) years.add(year);
  }

  return {
    cameraMakes: Array.from(makes).sort((a, b) => a.localeCompare(b, 'es')),
    cameraModels: getCameraModelsForMake(files, selectedMake),
    artists: Array.from(artists).sort((a, b) => a.localeCompare(b, 'es')),
    albums: getAlbumsForArtist(files, selectedArtist),
    genres: Array.from(genres).sort((a, b) => a.localeCompare(b, 'es')),
    years: Array.from(years).sort((a, b) => b.localeCompare(a)),
    totalWithExif,
    totalWithId3,
    totalWithAny,
  };
}

/**
 * Strictly filters files using ONLY extracted EXIF and ID3 metadata fields.
 * Never falls back to filename, folder, notes, textSnippet, lastModified, or AI info.
 */
export function filterFilesByMetadata(
  files: WorkspaceFile[],
  criteria: MetadataFilterCriteria
): WorkspaceFile[] {
  const queryNorm = normalizeForMatch(criteria.query);
  const makeNorm = normalizeForMatch(criteria.cameraMake);
  const modelNorm = normalizeForMatch(criteria.cameraModel);
  const artistNorm = normalizeForMatch(criteria.artist);
  const albumNorm = normalizeForMatch(criteria.album);
  const genreNorm = normalizeForMatch(criteria.genre);
  const yearTarget = criteria.year.trim();
  const dateFrom = criteria.dateFrom.trim();
  const dateTo = criteria.dateTo.trim();

  return files.filter((file) => {
    const meta = file.mediaMeta;
    if (!meta) return false;

    const hasExif = hasExifMetadata(file);
    const hasId3 = hasId3Metadata(file);
    if (!hasExif && !hasId3) return false;

    if (criteria.scope === 'exif' && !hasExif) return false;
    if (criteria.scope === 'id3' && !hasId3) return false;

    // EXIF strict field checks
    if (makeNorm) {
      if (normalizeForMatch(cleanValue(meta.cameraMake)) !== makeNorm) return false;
    }
    if (modelNorm) {
      if (normalizeForMatch(cleanValue(meta.cameraModel)) !== modelNorm) return false;
    }
    if (dateFrom || dateTo) {
      const exifDate = extractDateOnly(meta.dateTaken);
      if (!exifDate) return false;
      if (dateFrom && exifDate < dateFrom) return false;
      if (dateTo && exifDate > dateTo) return false;
    }

    // ID3 strict field checks
    if (artistNorm) {
      if (normalizeForMatch(cleanValue(meta.artist)) !== artistNorm) return false;
    }
    if (albumNorm) {
      if (normalizeForMatch(cleanValue(meta.album)) !== albumNorm) return false;
    }
    if (genreNorm) {
      const fileGenre = cleanValue(meta.genre) || 'Sin género';
      if (normalizeForMatch(fileGenre) !== genreNorm) return false;
    }

    // Shared strict year check (only from mediaMeta.year or mediaMeta.dateTaken)
    if (yearTarget) {
      const exifYear = extractDateOnly(meta.dateTaken).slice(0, 4);
      const id3YearMatch = cleanValue(meta.year).match(/\b(\d{4})\b/);
      const id3Year = id3YearMatch ? id3YearMatch[1] : '';
      if (criteria.scope === 'exif') {
        if (exifYear !== yearTarget) return false;
      } else if (criteria.scope === 'id3') {
        if (id3Year !== yearTarget) return false;
      } else {
        if (exifYear !== yearTarget && id3Year !== yearTarget) return false;
      }
    }

    // Strict free-text query across ONLY extracted EXIF/ID3 values in scope
    if (queryNorm) {
      const searchableValues: string[] = [];
      if (criteria.scope !== 'id3') {
        if (meta.cameraMake) searchableValues.push(meta.cameraMake);
        if (meta.cameraModel) searchableValues.push(meta.cameraModel);
        if (meta.dateTaken) searchableValues.push(meta.dateTaken);
      }
      if (criteria.scope !== 'exif') {
        if (meta.title) searchableValues.push(meta.title);
        if (meta.artist) searchableValues.push(meta.artist);
        if (meta.album) searchableValues.push(meta.album);
        if (meta.genre) searchableValues.push(meta.genre);
        if (meta.year) searchableValues.push(meta.year);
      }
      const matched = searchableValues.some((v) =>
        normalizeForMatch(v).includes(queryNorm)
      );
      if (!matched) return false;
    }

    return true;
  });
}

/**
 * Formats a concise extracted-metadata summary line for Explorer rows when strict mode is active.
 */
export function formatExtractedMetadataSummary(
  file: WorkspaceFile,
  scope: MetadataScope = 'all_with_meta'
): string {
  const meta = file.mediaMeta;
  if (!meta) return '';

  const parts: string[] = [];
  if (scope !== 'id3' && hasExifMetadata(file)) {
    const cam = [cleanValue(meta.cameraMake), cleanValue(meta.cameraModel)]
      .filter(Boolean)
      .join(' ');
    const date = extractDateOnly(meta.dateTaken);
    const exifItems = [cam, date].filter(Boolean);
    if (exifItems.length > 0) parts.push(`EXIF: ${exifItems.join(' · ')}`);
  }

  if (scope !== 'exif' && hasId3Metadata(file)) {
    const id3Items = [
      cleanValue(meta.artist),
      cleanValue(meta.title),
      cleanValue(meta.album),
      cleanValue(meta.genre),
      cleanValue(meta.year),
    ].filter(Boolean);
    if (id3Items.length > 0) parts.push(`ID3: ${id3Items.join(' · ')}`);
  }

  return parts.join(' | ');
}

/**
 * Aggregates photo count by extracted EXIF capture year (ascending chronological order).
 */
export function buildExifYearDistribution(files: WorkspaceFile[]): ExifYearBucket[] {
  const buckets = new Map<string, { count: number; makes: Set<string> }>();
  for (const file of files) {
    if (!hasExifMetadata(file)) continue;
    const exifDate = extractDateOnly(file.mediaMeta?.dateTaken);
    if (!exifDate) continue;
    const year = exifDate.slice(0, 4);
    const entry = buckets.get(year) ?? { count: 0, makes: new Set<string>() };
    entry.count += 1;
    const make = cleanValue(file.mediaMeta?.cameraMake);
    if (make) entry.makes.add(make);
    buckets.set(year, entry);
  }

  return Array.from(buckets.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([year, data]) => ({
      year,
      count: data.count,
      makesSummary: Array.from(data.makes).sort((a, b) => a.localeCompare(b, 'es')).join(', '),
    }));
}

/**
 * Aggregates audio track count by extracted ID3 genre (descending by count, then A-Z).
 */
export function buildId3GenreDistribution(files: WorkspaceFile[]): Id3GenreBucket[] {
  const buckets = new Map<string, { count: number; artists: Set<string> }>();
  for (const file of files) {
    if (!hasId3Metadata(file)) continue;
    const genre = cleanValue(file.mediaMeta?.genre) || 'Sin género';
    const entry = buckets.get(genre) ?? { count: 0, artists: new Set<string>() };
    entry.count += 1;
    const artist = cleanValue(file.mediaMeta?.artist);
    if (artist) entry.artists.add(artist);
    buckets.set(genre, entry);
  }

  return Array.from(buckets.entries())
    .sort((a, b) => b[1].count - a[1].count || a[0].localeCompare(b[0], 'es'))
    .map(([genre, data]) => ({
      genre,
      count: data.count,
      artistsSummary: Array.from(data.artists).sort((a, b) => a.localeCompare(b, 'es')).join(', '),
    }));
}
