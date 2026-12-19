import test from 'node:test';
import assert from 'node:assert/strict';
import { createDemoFiles, DEFAULT_AUTO_RULES } from '../data/demoWorkspace';
import { DEFAULT_QUALITY_PROFILES, findDuplicateGroups } from './fileEngine';
import { runLocalAiInstruction, scoreFilesLocally, type LocalAiContext } from './localAiAgent';

function buildContext(overrides: Partial<LocalAiContext> = {}): LocalAiContext {
  const files = overrides.files ?? createDemoFiles();
  return {
    files,
    duplicateGroups: overrides.duplicateGroups ?? findDuplicateGroups(files),
    autoRules: DEFAULT_AUTO_RULES,
    history: [],
    activeQualityProfile: DEFAULT_QUALITY_PROFILES[0],
    namingPreference: 'spanish',
    groupBySeason: false,
    keeperStrategy: 'highest_quality',
    visualThreshold: 85,
    hasDiskHandle: false,
    ...overrides,
  };
}

test('runLocalAiInstruction detects EXIF camera and year filters accurately', () => {
  const ctx = buildContext();
  const res = runLocalAiInstruction('Busca fotos de Canon de 2024', ctx);

  assert.equal(res.effects?.navigateTab, 'explorer');
  assert.equal(res.effects?.metadataFilter?.scope, 'exif');
  assert.equal(res.effects?.metadataFilter?.cameraMake, 'Canon');
  assert.equal(res.effects?.metadataFilter?.year, '2024');
  assert.equal(res.matchedFiles.length, 1);
  assert.equal(res.matchedFiles[0].id, 'f-photo-2024');
});

test('runLocalAiInstruction detects ID3 genre filters accurately', () => {
  const ctx = buildContext();
  const res = runLocalAiInstruction('Filtra música electrónica', ctx);

  assert.equal(res.effects?.metadataFilter?.scope, 'id3');
  assert.equal(res.effects?.metadataFilter?.genre, 'Electrónica');
  assert.equal(res.matchedFiles.length, 2);
});

test('runLocalAiInstruction prepares quarantine action for junk files', () => {
  const ctx = buildContext();
  const res = runLocalAiInstruction('Mueve los archivos temporales a cuarentena', ctx);

  assert.equal(res.action?.type, 'quarantine_files');
  if (res.action?.type === 'quarantine_files') {
    assert.equal(res.action.fileIds.length, 3);
    assert.equal(res.action.historyType, 'delete_junk');
  }
});

test('runLocalAiInstruction prepares quarantine action for duplicate groups', () => {
  const ctx = buildContext();
  const res = runLocalAiInstruction('Elimina los duplicados y quédate con el mejor', ctx);

  assert.equal(res.action?.type, 'quarantine_files');
  if (res.action?.type === 'quarantine_files') {
    assert.equal(res.action.historyType, 'delete_duplicates');
    assert.equal(res.action.fileIds.length, 5);
  }
});

test('runLocalAiInstruction runs cross-language consolidation with season grouping', () => {
  const ctx = buildContext();
  const res = runLocalAiInstruction('Unifica las novelas turcas por temporada', ctx);

  assert.equal(res.effects?.navigateTab, 'organizer');
  assert.equal(res.effects?.organizerSubTab, 'auto');
  assert.equal(res.effects?.previewConsolidation?.groupBySeason, true);
  assert.ok((res.effects?.previewConsolidation?.groups.length ?? 0) >= 1);
  assert.equal(res.action?.type, 'apply_consolidation');
});

test('runLocalAiInstruction supports size queries and contextual follow-up move', () => {
  const ctx = buildContext();
  const searchRes = runLocalAiInstruction('Busca archivos PDF', ctx);
  assert.equal(searchRes.matchedFiles.length, 3);

  const followUpRes = runLocalAiInstruction('Muévelos a Documentos/PDF', {
    ...ctx,
    lastMatchedFileIds: searchRes.matchedFiles.map((f) => f.id),
  });
  assert.equal(followUpRes.action?.type, 'move_files');
  if (followUpRes.action?.type === 'move_files') {
    assert.equal(followUpRes.action.targetFolder, 'Documentos/PDF');
    assert.equal(followUpRes.action.fileIds.length, 3);
  }
});

test('scoreFilesLocally handles MB size thresholds cleanly', () => {
  const files = createDemoFiles();
  const heavy = scoreFilesLocally(files, 'archivos mayores a 500 MB');
  assert.ok(heavy.length >= 3);
  assert.ok(heavy.every((r) => r.file.sizeBytes >= 500 * 1024 * 1024));
});

test('runLocalAiInstruction creates automatic rules and switches theme', () => {
  const ctx = buildContext();

  const themeRes = runLocalAiInstruction('Cambia a modo oscuro', ctx);
  assert.equal(themeRes.effects?.setTheme, 'dark');

  const ruleRes = runLocalAiInstruction('Crea una regla para mover .exe a Software', ctx);
  assert.equal(ruleRes.action?.type, 'create_rule');
  if (ruleRes.action?.type === 'create_rule') {
    assert.equal(ruleRes.action.rule.matchType, 'extension');
    assert.equal(ruleRes.action.rule.pattern, 'exe');
    assert.equal(ruleRes.action.rule.targetFolder, 'Software');
  }
});

test('runLocalAiInstruction computes live local workspace diagnostics', () => {
  const ctx = buildContext();
  const diag = runLocalAiInstruction('¿Qué puedo limpiar ahora?', ctx);

  assert.equal(diag.categoryLabel, 'Diagnóstico local');
  assert.match(diag.reply, /30 archivos activos/);
  assert.match(diag.reply, /5 duplicados/);
  assert.match(diag.reply, /3 temporales/);
});
