import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAiIdentificationFromClip,
  buildFileSemanticText,
  buildSmolLmMessages,
  buildTranscriptSnippet,
  cosineSimilarity,
  OPEN_SOURCE_MODELS,
  parseSmolLmReply,
  rankByCosineEmbeddings,
} from './openSourceAi';
import { createDemoFiles } from '../data/demoWorkspace';

test('cosineSimilarity computes exact similarity and handles empty/zero vectors', () => {
  assert.equal(cosineSimilarity([1, 0, 0], [1, 0, 0]), 1);
  assert.equal(cosineSimilarity([1, 0], [0, 1]), 0);
  assert.equal(cosineSimilarity([], []), 0);
  assert.equal(cosineSimilarity([0, 0], [1, 2]), 0);
  assert.ok(cosineSimilarity([1, 1], [1, 0.9]) > 0.99);
});

test('rankByCosineEmbeddings orders hits descending and filters below threshold', () => {
  const hits = rankByCosineEmbeddings(
    [1, 0, 0],
    [
      { id: 'low', embedding: [0.05, 0.99, 0] },
      { id: 'mid', embedding: [0.6, 0.8, 0] },
      { id: 'high', embedding: [0.95, 0.3, 0] },
    ],
    { minScore: 0.3, topK: 5 }
  );

  assert.deepEqual(
    hits.map((h) => h.id),
    ['high', 'mid']
  );
  assert.ok(hits[0].percent > hits[1].percent);
});

test('buildFileSemanticText includes EXIF, ID3 and folder attributes cleanly', () => {
  const files = createDemoFiles();
  const canonPhoto = files.find((f) => f.mediaMeta?.cameraMake === 'Canon');
  assert.ok(canonPhoto);
  const text = buildFileSemanticText(canonPhoto);
  assert.ok(text.includes('Canon'));
  assert.ok(text.includes('EOS R6'));
  assert.ok(text.includes('Fotos'));
});

test('buildSmolLmMessages embeds compact Spanish system context and user prompt', () => {
  const msgs = buildSmolLmMessages('¿Cómo libero espacio rápido?', {
    rootPath: 'C:\\Users\\Carlos\\Descargas',
    activeCount: 30,
    totalSizeText: '5.2 GB',
    dupCount: 5,
    junkCount: 3,
    sampleFiles: ['Thumbs.db', 'video_sin_titulo_4k.mp4'],
  });
  assert.equal(msgs.length, 2);
  assert.equal(msgs[0].role, 'system');
  assert.ok(msgs[0].content.includes('30'));
  assert.ok(msgs[0].content.includes('5.2 GB'));
  assert.equal(msgs[1].content, '¿Cómo libero espacio rápido?');
});

test('parseSmolLmReply extracts optional [CMD: ...] cleanly', () => {
  const parsed = parseSmolLmReply(
    'Puedes eliminar los archivos temporales primero. [CMD: Mueve los archivos temporales a cuarentena]<|im_end|>'
  );
  assert.equal(parsed.reply, 'Puedes eliminar los archivos temporales primero.');
  assert.equal(parsed.suggestedCommand, 'Mueve los archivos temporales a cuarentena');
});

test('OPEN_SOURCE_MODELS defines builtin, minilm, clip, whisper, and smollm2 metadata', () => {
  assert.equal(OPEN_SOURCE_MODELS.minilm.license, 'Apache-2.0');
  assert.equal(OPEN_SOURCE_MODELS.clip.hfModelId, 'Xenova/clip-vit-base-patch32');
  assert.equal(OPEN_SOURCE_MODELS.whisper.hfModelId, 'Xenova/whisper-tiny');
  assert.equal(OPEN_SOURCE_MODELS.smollm2.hfModelId, 'onnx-community/SmolLM2-135M-Instruct-ONNX');
});

test('buildAiIdentificationFromClip maps top visual score to Spanish folder and filename', () => {
  const photo = createDemoFiles().find((f) => f.id === 'f-sagrada-wa')!;
  const ai = buildAiIdentificationFromClip(photo, [
    { label: 'architecture building cathedral landmark', score: 0.78 },
    { label: 'food meal restaurant dish plate', score: 0.04 },
  ]);
  assert.equal(ai.suggestedFolder, 'Fotos/Arquitectura');
  assert.match(ai.suggestedFilename, /^arquitectura_urbana_2025-04-14\.jpg$/);
  assert.ok(ai.tags.includes('ia-visual-local'));
});

test('buildTranscriptSnippet normalizes whitespace and truncates cleanly', () => {
  assert.equal(buildTranscriptSnippet('  Hola   mundo  local  '), 'Hola mundo local');
  assert.ok(buildTranscriptSnippet('a '.repeat(250), 60).endsWith('…'));
});
