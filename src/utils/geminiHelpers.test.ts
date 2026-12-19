import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildLiveWsUrl,
  computeCosineSimilarity,
  parseDecisionSummary,
  rankEmbeddedCandidates,
  resolveAudioMimeType,
  resolveDocumentMimeType,
} from './geminiHelpers';

test('resolveDocumentMimeType maps PDF, DOCX, XLSX, and PPTX and rejects unsupported extensions', () => {
  assert.equal(resolveDocumentMimeType('contrato.pdf'), 'application/pdf');
  assert.equal(
    resolveDocumentMimeType('memoria.docx'),
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  );
  assert.equal(
    resolveDocumentMimeType('presupuesto.xlsx'),
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  );
  assert.equal(
    resolveDocumentMimeType('presentacion.pptx'),
    'application/vnd.openxmlformats-officedocument.presentationml.presentation'
  );
  assert.equal(resolveDocumentMimeType('script.exe'), null);
});

test('resolveAudioMimeType normalizes audio/mp3 and audio/x-wav cleanly', () => {
  assert.equal(resolveAudioMimeType('nota.mp3', 'audio/mp3'), 'audio/mpeg');
  assert.equal(resolveAudioMimeType('grabacion.wav', 'audio/x-wav'), 'audio/wav');
  assert.equal(resolveAudioMimeType('pista.flac'), 'audio/flac');
  assert.equal(resolveAudioMimeType('foto.jpg', 'image/jpeg'), null);
});

test('computeCosineSimilarity and rankEmbeddedCandidates rank nearest vectors first', () => {
  assert.equal(computeCosineSimilarity([1, 0], [1, 0]), 1);
  assert.equal(computeCosineSimilarity([1, 0], [0, 1]), 0);
  const ranked = rankEmbeddedCandidates(
    [1, 0, 0],
    [
      { item: { id: 'far' }, vector: [0, 1, 0] },
      { item: { id: 'mid' }, vector: [0.6, 0.8, 0] },
      { item: { id: 'near' }, vector: [0.95, 0.31, 0] },
    ],
    5,
    0.3
  );
  assert.deepEqual(
    ranked.map((r) => r.item.id),
    ['near', 'mid']
  );
});

test('parseDecisionSummary extracts noul, choice, and rubric score metrics safely', () => {
  const parsed = parseDecisionSummary({
    is_junk: { type: 'noul', noul: 0.88, confidence: 0.88 },
    keep_action: {
      type: 'choice',
      choice: 'quarantine',
      confidence: 0.82,
      probabilities: { quarantine: 0.82, archive: 0.12, keep: 0.04, rename: 0.02 },
    },
    priority_score: {
      type: 'score',
      score: 0.3,
      confidence: 0.79,
      probabilities: { '0': 0.75, '1': 0.25 },
      legend: { '0': 'Descartable', '1': 'Rutina' },
    },
    document_scope: { type: 'choice', choice: 'sistema', confidence: 0.91 },
  });

  assert.equal(parsed.isJunkRecommended, true);
  assert.equal(parsed.recommendedAction, 'quarantine');
  assert.equal(parsed.priorityNormalizedPct, 10);
  assert.equal(parsed.priorityLabel, 'Descartable');
  assert.equal(parsed.scopeChoice, 'sistema');
});

test('buildLiveWsUrl switches ws/wss according to protocol and encodes query params', () => {
  assert.equal(
    buildLiveWsUrl('/ws/live-translate', { lang: 'es', voice: 'Kore' }, { protocol: 'https:', host: 'app.example.com' }),
    'wss://app.example.com/ws/live-translate?lang=es&voice=Kore'
  );
  assert.equal(
    buildLiveWsUrl('ws/live-voice', undefined, { protocol: 'http:', host: 'localhost:3000' }),
    'ws://localhost:3000/ws/live-voice'
  );
});
