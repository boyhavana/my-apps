import test from 'node:test';
import assert from 'node:assert/strict';
import { createDemoFiles } from '../data/demoWorkspace';
import {
  buildExifYearDistribution,
  buildId3GenreDistribution,
  DEFAULT_METADATA_FILTER,
  extractMetadataFacets,
  filterFilesByMetadata,
  formatExtractedMetadataSummary,
  getActiveMetadataFilterCount,
  getAlbumsForArtist,
  getCameraModelsForMake,
  hasExifMetadata,
  hasId3Metadata,
} from './metadataFilter';

test('strict EXIF/ID3 classification ignores files without mediaMeta', () => {
  const files = createDemoFiles();
  const waPhoto = files.find((f) => f.id === 'f-sagrada-wa')!;
  const origPhoto = files.find((f) => f.id === 'f-sagrada-orig')!;
  const audio = files.find((f) => f.id === 'f-audio-1')!;
  const videoWithNote = files.find((f) => f.id === 'f-video-1')!;

  assert.equal(hasExifMetadata(origPhoto), true);
  assert.equal(hasId3Metadata(origPhoto), false);
  assert.equal(hasExifMetadata(waPhoto), false);
  assert.equal(hasId3Metadata(audio), true);
  assert.equal(hasExifMetadata(audio), false);
  assert.equal(hasExifMetadata(videoWithNote), false);
  assert.equal(hasId3Metadata(videoWithNote), false);
});

test('filterFilesByMetadata strictly excludes filename/note/lastModified matches without extracted tags', () => {
  const files = createDemoFiles();

  // "Hans Zimmer" appears only in video_sin_titulo_4k.mp4 note, NOT in ID3/EXIF
  const zimmerMatches = filterFilesByMetadata(files, {
    ...DEFAULT_METADATA_FILTER,
    query: 'Hans Zimmer',
  });
  assert.equal(zimmerMatches.length, 0);

  // "sagrada" appears in filename/folder, NOT in EXIF camera/date
  const filenameMatches = filterFilesByMetadata(files, {
    ...DEFAULT_METADATA_FILTER,
    query: 'sagrada',
  });
  assert.equal(filenameMatches.length, 0);

  // Year 2025 must ONLY include files with EXIF dateTaken in 2025 (excluding IMG_20250412_WA0043.jpg)
  const year2025 = filterFilesByMetadata(files, {
    ...DEFAULT_METADATA_FILTER,
    scope: 'exif',
    year: '2025',
  });
  assert.equal(year2025.some((f) => f.id === 'f-sagrada-wa'), false);
  assert.equal(year2025.some((f) => f.id === 'f-sagrada-orig'), true);
  assert.equal(year2025.some((f) => f.id === 'f-lake-orig'), true);
  assert.equal(year2025.some((f) => f.id === 'f-synth-orig'), true);
});

test('filterFilesByMetadata matches EXIF cameraMake, cameraModel and capture date range', () => {
  const files = createDemoFiles();

  const canon = filterFilesByMetadata(files, {
    ...DEFAULT_METADATA_FILTER,
    scope: 'exif',
    cameraMake: 'Canon',
    cameraModel: 'EOS R6',
  });
  assert.equal(canon.length, 3);
  assert.ok(canon.every((f) => f.mediaMeta?.cameraMake === 'Canon'));

  const dateRange = filterFilesByMetadata(files, {
    ...DEFAULT_METADATA_FILTER,
    scope: 'exif',
    dateFrom: '2025-03-01',
    dateTo: '2025-04-30',
  });
  assert.deepEqual(
    dateRange.map((f) => f.id).sort(),
    ['f-sagrada-dup', 'f-sagrada-orig']
  );
});

test('filterFilesByMetadata matches ID3 artist, album, title and year case/accent insensitively', () => {
  const files = createDemoFiles();

  const pink = filterFilesByMetadata(files, {
    ...DEFAULT_METADATA_FILTER,
    scope: 'id3',
    artist: 'Pink Floyd',
  });
  assert.equal(pink.length, 1);
  assert.equal(pink[0].id, 'f-audio-1');

  const queryMatch = filterFilesByMetadata(files, {
    ...DEFAULT_METADATA_FILTER,
    scope: 'id3',
    query: 'dark side',
  });
  assert.equal(queryMatch.length, 1);
  assert.equal(queryMatch[0].id, 'f-audio-1');

  // Even when scope is exif, ID3 query must NOT match
  const wrongScope = filterFilesByMetadata(files, {
    ...DEFAULT_METADATA_FILTER,
    scope: 'exif',
    query: 'Pink Floyd',
  });
  assert.equal(wrongScope.length, 0);
});

test('extractMetadataFacets, cascading options, active count and summary line work accurately', () => {
  const files = createDemoFiles();
  const facets = extractMetadataFacets(files);

  assert.ok(facets.cameraMakes.includes('Canon'));
  assert.ok(facets.cameraMakes.includes('Sony'));
  assert.ok(facets.cameraMakes.includes('Fujifilm'));
  assert.ok(facets.cameraMakes.includes('Nikon'));
  assert.deepEqual(getCameraModelsForMake(files, 'Sony'), ['ILCE-7M4']);
  assert.deepEqual(getAlbumsForArtist(files, 'Pink Floyd'), ['The Dark Side of the Moon']);
  assert.ok(facets.genres.includes('Electrónica'));
  assert.ok(facets.genres.includes('Rock progresivo'));
  assert.ok(facets.years.includes('2025'));
  assert.ok(facets.years.includes('2024'));
  assert.ok(facets.years.includes('2023'));
  assert.ok(facets.years.includes('1973'));
  assert.equal(facets.totalWithExif, 6);
  assert.equal(facets.totalWithId3, 4);

  assert.equal(getActiveMetadataFilterCount(DEFAULT_METADATA_FILTER), 0);
  assert.equal(
    getActiveMetadataFilterCount({
      ...DEFAULT_METADATA_FILTER,
      scope: 'exif',
      cameraMake: 'Canon',
      year: '2025',
    }),
    3
  );

  const photo = files.find((f) => f.id === 'f-sagrada-orig')!;
  assert.equal(formatExtractedMetadataSummary(photo, 'exif'), 'EXIF: Canon EOS R6 · 2025-04-12');

  const audio = files.find((f) => f.id === 'f-audio-1')!;
  assert.equal(
    formatExtractedMetadataSummary(audio, 'id3'),
    'ID3: Pink Floyd · Time · The Dark Side of the Moon · Rock progresivo · 1973'
  );
});

test('filterFilesByMetadata filters strictly by ID3 genre', () => {
  const files = createDemoFiles();
  const electronic = filterFilesByMetadata(files, {
    ...DEFAULT_METADATA_FILTER,
    scope: 'id3',
    genre: 'Electrónica',
  });
  assert.equal(electronic.length, 2);
  assert.deepEqual(
    electronic.map((f) => f.id).sort(),
    ['f-audio-3', 'f-audio-4']
  );
});

test('buildExifYearDistribution and buildId3GenreDistribution aggregate counts cleanly', () => {
  const files = createDemoFiles();

  const yearDist = buildExifYearDistribution(files);
  assert.deepEqual(
    yearDist.map((d) => ({ year: d.year, count: d.count })),
    [
      { year: '2023', count: 1 },
      { year: '2024', count: 1 },
      { year: '2025', count: 4 },
    ]
  );

  const genreDist = buildId3GenreDistribution(files);
  assert.equal(genreDist[0].genre, 'Electrónica');
  assert.equal(genreDist[0].count, 2);
  assert.equal(genreDist.length, 3);
});
