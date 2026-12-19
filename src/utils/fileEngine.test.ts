import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFolderTree,
  buildLocalConsolidationPlan,
  buildRuleBasedPlan,
  chooseBestKeeper,
  computeHammingDistance,
  computeQualityScore,
  computeSimilarityPercent,
  computeStorageBreakdown,
  DEFAULT_QUALITY_PROFILES,
  describeQualityWinner,
  detectSpanishOrSubtitled,
  evaluateAutoRules,
  findDuplicateGroups,
  findEmptyFoldersAfterMoves,
  findSidecarFiles,
  formatBytes,
  generatePowerShellPlanScript,
  generatePowerShellUndoScript,
  generateWindowsRegScript,
  getFormatQualityRank,
  isCrypticFilename,
  isJunkOrTempFile,
  normalizeFilename,
  parseEpisodeInfo,
  sanitizeWindowsFilename,
  selectBestQualityFile,
} from './fileEngine';
import { extractJpegExif, extractMp3Id3 } from './mediaMetadata';
import { createDemoFiles } from '../data/demoWorkspace';
import type { AutoRule } from '../types';

test('normalizeFilename strips Windows copy suffixes, WA codes and extensions', () => {
  assert.equal(normalizeFilename('presupuesto_reforma_casa (1).pdf'), 'presupuesto reforma casa');
  assert.equal(normalizeFilename('Informe - copia (2).docx'), 'informe');
  assert.equal(normalizeFilename('Foto_Verano_WA0043_final.jpg'), 'foto verano');
});

test('sanitizeWindowsFilename removes invalid Windows path characters', () => {
  assert.equal(sanitizeWindowsFilename('Factura: 2025/05*?', 'pdf'), 'Factura 2025 05.pdf');
  assert.equal(sanitizeWindowsFilename('   ', 'jpg'), 'archivo.jpg');
});

test('isJunkOrTempFile identifies Windows temporary and lock files', () => {
  assert.equal(isJunkOrTempFile('Thumbs.db', 2000), true);
  assert.equal(isJunkOrTempFile('~$documento.docx', 162), true);
  assert.equal(isJunkOrTempFile('archivo.crdownload', 50000), true);
  assert.equal(isJunkOrTempFile('contrato_firmado.pdf', 50000), false);
});

test('perceptual dHash Hamming distance and similarity percent work accurately', () => {
  assert.equal(computeHammingDistance('8e9c9c8e8c8e9c8e', '8e9c9c8e8c8e9c8e'), 0);
  assert.equal(computeHammingDistance('8e9c9c8e8c8e9c8e', '8e9c9c8e8c8e9c8f'), 1);
  assert.equal(computeSimilarityPercent('8e9c9c8e8c8e9c8e', '8e9c9c8e8c8e9c8f'), 98);
});

test('findDuplicateGroups detects exact SHA-256, visual dHash and normalized name duplicates', () => {
  const files = createDemoFiles();
  const groups = findDuplicateGroups(files, { visualThreshold: 85, keeperStrategy: 'highest_quality' });

  const exact = groups.filter((g) => g.matchType === 'exact');
  const visual = groups.filter((g) => g.matchType === 'visual');
  const name = groups.filter((g) => g.matchType === 'name');

  assert.equal(exact.length, 2, 'Expected Sagrada Familia + Interstellar video exact groups');
  assert.equal(visual.length, 2, 'Expected Sagrada WA compressed + Patagonia resized visual groups');
  assert.equal(name.length, 1, 'Expected presupuesto_reforma_casa normalized name group');

  const sagradaExact = exact.find((g) => g.fileIds.includes('f-sagrada-orig'));
  assert.ok(sagradaExact);
  assert.equal(sagradaExact.keeperId, 'f-sagrada-orig');
});

test('chooseBestKeeper respects strategy', () => {
  const files = createDemoFiles().filter((f) => f.id === 'f-sagrada-orig' || f.id === 'f-sagrada-wa');
  assert.equal(chooseBestKeeper(files, 'highest_quality').id, 'f-sagrada-orig');
  assert.equal(chooseBestKeeper(files, 'oldest').id, 'f-sagrada-orig');
  assert.equal(chooseBestKeeper(files, 'deepest_path').id, 'f-sagrada-orig');
});

test('chooseBestKeeper prefers clean original filename for non-image documents of similar size', () => {
  const docs = createDemoFiles().filter((f) => f.id === 'f-pdf-1' || f.id === 'f-pdf-2');
  assert.equal(chooseBestKeeper(docs, 'highest_quality').id, 'f-pdf-1');
});

test('formatBytes renders clean human-readable units', () => {
  assert.equal(formatBytes(0), '0 B');
  assert.equal(formatBytes(512), '512 B');
  assert.equal(formatBytes(1024 * 1024 * 4.5), '4.5 MB');
});

test('buildRuleBasedPlan classifies junk and groups by date or category', () => {
  const files = createDemoFiles();
  const byCat = buildRuleBasedPlan(files, 'by_category');
  const junkItem = byCat.find((i) => i.fileId === 'f-tmp-1');
  assert.ok(junkItem?.isJunkCandidate);
  assert.equal(junkItem?.suggestedFolder, '_Para_Revisar/Temporales');

  const byDate = buildRuleBasedPlan(files, 'by_date');
  const sagrada = byDate.find((i) => i.fileId === 'f-sagrada-orig');
  assert.equal(sagrada?.suggestedFolder, '2025/04');
});

test('Windows integration scripts generate valid .reg and Recycle Bin PowerShell commands', () => {
  const reg = generateWindowsRegScript('http://localhost:3000');
  assert.match(reg, /Windows Registry Editor Version 5\.00/);
  assert.match(reg, /Organizar con OrdenaIA/);
  assert.match(reg, /ordenaia_menu_contextual\.reg/);

  const files = createDemoFiles();
  const plan = buildRuleBasedPlan(files, 'by_category');
  const trashedDup = files.find((f) => f.id === 'f-sagrada-dup')!;
  const ps = generatePowerShellPlanScript({
    rootPath: "C:\\Users\\O'Connor\\Descargas",
    planItems: plan,
    duplicateFilesToTrash: [trashedDup],
    dryRun: true,
  });
  assert.match(ps, /SendToRecycleBin/);
  assert.match(ps, /O''Connor/);
  const moveSection = ps.split('# --- 2. Organización')[1] ?? '';
  assert.equal(moveSection.includes('dsc_09182_final_copia.jpg'), false);

  const undo = generatePowerShellUndoScript('C:\\Users\\Carlos\\Descargas');
  assert.match(undo, /ordenaia_registro_deshacer\.json/);
});

test('isCrypticFilename flags generic camera/download names and leaves clean titles alone', () => {
  assert.equal(isCrypticFilename('IMG_20250412_WA0043.jpg'), true);
  assert.equal(isCrypticFilename('Track_03_Unknown.flac'), true);
  assert.equal(isCrypticFilename('video_sin_titulo_4k.mp4'), true);
  assert.equal(isCrypticFilename('sagrada_familia_fachada_2025.jpg'), false);
});

test('buildFolderTree and computeStorageBreakdown aggregate hierarchy and percentages', () => {
  const files = createDemoFiles();
  const tree = buildFolderTree(files);
  const fotos = tree.find((n) => n.name === 'Fotos');
  assert.ok(fotos);
  assert.equal(fotos.children[0].name, 'Barcelona');
  assert.ok(fotos.count >= 2);

  const slices = computeStorageBreakdown(files);
  assert.equal(slices[0].category, 'Videos');
  assert.ok(slices[0].percent > 50);
});

test('evaluateAutoRules resolves date templates and quarantine actions', () => {
  const files = createDemoFiles();
  const rules: AutoRule[] = [
    {
      id: 'r1',
      name: 'Cuarentena temporales',
      enabled: true,
      matchType: 'junk',
      pattern: '',
      action: 'quarantine',
      targetFolder: '_Cuarentena_OrdenaIA',
    },
    {
      id: 'r2',
      name: 'Instaladores',
      enabled: true,
      matchType: 'extension',
      pattern: 'exe,msi',
      action: 'move',
      targetFolder: 'Instaladores/{AAAA}-{MM}',
    },
  ];
  const matches = evaluateAutoRules(files, rules);
  assert.ok(matches.some((m) => m.file.id === 'f-tmp-1' && m.rule.action === 'quarantine'));
  const inst = matches.find((m) => m.file.id === 'f-inst-1');
  assert.equal(inst?.targetFolder, 'Instaladores/2025-04');
});

test('extractMp3Id3 parses ID3v1 TAG footer cleanly', () => {
  const tail = new Uint8Array(128);
  const write = (str: string, offset: number) => {
    for (let i = 0; i < str.length; i++) tail[offset + i] = str.charCodeAt(i);
  };
  write('TAG', 0);
  write('Time', 3);
  write('Pink Floyd', 33);
  write('Dark Side', 63);
  write('1973', 93);
  tail[127] = 17; // ID3v1 genre code 17 = Rock

  const meta = extractMp3Id3(new Uint8Array(0), tail);
  assert.equal(meta?.title, 'Time');
  assert.equal(meta?.artist, 'Pink Floyd');
  assert.equal(meta?.album, 'Dark Side');
  assert.equal(meta?.year, '1973');
  assert.equal(meta?.genre, 'Rock');
});

test('extractJpegExif returns undefined safely on non-EXIF buffers', () => {
  assert.equal(extractJpegExif(new Uint8Array([0x00, 0x01, 0x02])), undefined);
});

test('getFormatQualityRank orders formats accurately for video, audio and images', () => {
  assert.ok(getFormatQualityRank('mkv', 'Videos') > getFormatQualityRank('mp4', 'Videos'));
  assert.ok(getFormatQualityRank('mp4', 'Videos') > getFormatQualityRank('avi', 'Videos'));
  assert.ok(getFormatQualityRank('flac', 'Audio') > getFormatQualityRank('mp3', 'Audio'));
  assert.ok(getFormatQualityRank('png', 'Imágenes') > getFormatQualityRank('jpg', 'Imágenes'));
});

test('selectBestQualityFile picks higher resolution and format across different filenames and languages', () => {
  const files = createDemoFiles();
  const ep1Mp4 = files.find((f) => f.id === 'f-novela-1-mp4')!;
  const ep1Mkv = files.find((f) => f.id === 'f-novela-1-mkv')!;
  const winner1 = selectBestQualityFile([ep1Mp4, ep1Mkv]);
  assert.equal(winner1.id, 'f-novela-1-mkv');
  assert.ok(computeQualityScore(ep1Mkv) > computeQualityScore(ep1Mp4));
  assert.match(describeQualityWinner(winner1, [ep1Mp4]), /Mayor resolución|MKV/);

  const ep2Avi = files.find((f) => f.id === 'f-novela-2-avi')!;
  const ep2Mp4 = files.find((f) => f.id === 'f-novela-2-mp4')!;
  const winner2 = selectBestQualityFile([ep2Avi, ep2Mp4]);
  assert.equal(winner2.id, 'f-novela-2-mp4');
});

test('selectBestQualityFile prefers lossless FLAC over larger MP3 for audio', () => {
  const flac = {
    ...createDemoFiles().find((f) => f.id === 'f-audio-1')!,
    id: 'a-flac',
    extension: 'flac',
    sizeBytes: 28_000_000,
  };
  const mp3 = {
    ...flac,
    id: 'a-mp3',
    extension: 'mp3',
    sizeBytes: 35_000_000,
  };
  assert.equal(selectBestQualityFile([mp3, flac]).id, 'a-flac');
});

test('parseEpisodeInfo handles Spanish, Turkish and SxxExx naming formats', () => {
  assert.deepEqual(parseEpisodeInfo('Lejos de mi - Capitulo 01.mp4'), {
    season: null,
    episode: 1,
    seriesHint: 'lejos de mi',
  });
  assert.equal(parseEpisodeInfo('Uzak.Sehir.Bolum.03.1080p.mkv').episode, 3);
  assert.equal(parseEpisodeInfo('Serie_T02_Cap_05.mkv').season, 2);
  assert.equal(parseEpisodeInfo('Serie_T02_Cap_05.mkv').episode, 5);
  assert.equal(parseEpisodeInfo('My.Show.S03E09.1080p.mp4').season, 3);
  assert.equal(parseEpisodeInfo('My.Show.S03E09.1080p.mp4').episode, 9);
});

test('findSidecarFiles pairs SRT/ASS subtitles in the same folder with videos', () => {
  const files = createDemoFiles();
  const ep1Mp4 = files.find((f) => f.id === 'f-novela-1-mp4')!;
  const subsMp4 = findSidecarFiles(ep1Mp4, files);
  assert.ok(subsMp4.some((s) => s.id === 'f-novela-1-srt-es'));

  const ep1Mkv = files.find((f) => f.id === 'f-novela-1-mkv')!;
  const subsMkv = findSidecarFiles(ep1Mkv, files);
  assert.ok(subsMkv.some((s) => s.id === 'f-novela-1-srt-tr'));
});

test('QualityProfile tv_mp4 prefers MP4 over MKV and spanish_subs prioritizes Spanish copies', () => {
  const files = createDemoFiles();
  const ep1Mp4 = files.find((f) => f.id === 'f-novela-1-mp4')!;
  const ep1Mkv = files.find((f) => f.id === 'f-novela-1-mkv')!;
  const sameResMkv = { ...ep1Mkv, width: 1280, height: 720 };

  const tvProfile = DEFAULT_QUALITY_PROFILES.find((p) => p.id === 'tv_mp4')!;
  assert.equal(selectBestQualityFile([sameResMkv, ep1Mp4], tvProfile).id, 'f-novela-1-mp4');

  const esProfile = DEFAULT_QUALITY_PROFILES.find((p) => p.id === 'spanish_subs')!;
  assert.equal(detectSpanishOrSubtitled(ep1Mp4), true);
  assert.equal(selectBestQualityFile([ep1Mkv, ep1Mp4], esProfile).id, 'f-novela-1-mp4');
});

test('buildLocalConsolidationPlan merges Turkish series folders, keeps original winner names, links subtitles and groups seasons', () => {
  const files = createDemoFiles();
  const maxProfile = DEFAULT_QUALITY_PROFILES.find((p) => p.id === 'max_quality')!;
  const plan = buildLocalConsolidationPlan(files, {
    namingPreference: 'spanish',
    groupBySeason: true,
    qualityProfile: maxProfile,
  });

  assert.equal(plan.groups.length, 1);
  const grp = plan.groups[0];
  assert.equal(grp.targetFolder, 'Novelas Turcas/Lejos de mi');
  assert.equal(grp.engine, 'local');

  const ep1 = grp.items.find((i) => i.episode === 1)!;
  assert.equal(ep1.keeperId, 'f-novela-1-mkv');
  assert.equal(ep1.targetFilename, 'Uzak.Sehir.Bolum.01.1080p.mkv');
  assert.equal(ep1.targetSubfolder, 'Temporada 01');
  assert.ok(ep1.sidecarFileIds?.includes('f-novela-1-srt-es'));
  assert.ok(ep1.sidecarFileIds?.includes('f-novela-1-srt-tr'));

  const ep2 = grp.items.find((i) => i.episode === 2)!;
  assert.equal(ep2.keeperId, 'f-novela-2-mp4');
  assert.equal(ep2.targetFilename, 'Capitulo_02_HD.mp4');
});

test('findEmptyFoldersAfterMoves detects vacated folders sorted deepest-first', () => {
  const files = createDemoFiles();
  const empty = findEmptyFoldersAfterMoves(
    files,
    [
      { fileId: 'f-novela-1-mkv', targetFolder: 'Novelas Turcas/Lejos de mi' },
      { fileId: 'f-novela-3-mkv', targetFolder: 'Novelas Turcas/Lejos de mi' },
      { fileId: 'f-novela-1-srt-tr', targetFolder: 'Novelas Turcas/Lejos de mi' },
    ],
    ['f-novela-2-avi']
  );
  assert.ok(empty.includes('Novelas Turcas/Uzak Sehir'));
  assert.equal(empty.includes('Novelas Turcas/Lejos de mi'), false);
});

