import test from 'node:test';
import assert from 'node:assert/strict';
import { createDemoFiles } from '../data/demoWorkspace';
import { previewBulkRenameTemplate, renderRenameTemplate } from './renameTemplates';

test('renderRenameTemplate formats music ID3 tokens and preserves extension cleanly', () => {
  const audio = createDemoFiles().find((f) => f.id === 'f-audio-2')!;
  const rendered = renderRenameTemplate(audio, '{artista} - {titulo}');
  assert.equal(rendered, 'Soda Stereo - Persiana Americana.mp3');
});

test('renderRenameTemplate formats EXIF camera and capture date tokens safely', () => {
  const photo = createDemoFiles().find((f) => f.id === 'f-photo-2024')!;
  const rendered = renderRenameTemplate(photo, '{fecha}_{camara}_{nombre}');
  assert.equal(rendered, '2024-10-05_Canon EOS R6_sesiones_nocturnas_madrid_2024.jpg');
});

test('previewBulkRenameTemplate avoids filename collisions within the same folder', () => {
  const files = createDemoFiles().filter((f) => f.folder === 'Musica');
  const previews = previewBulkRenameTemplate(files, '{genero}_{anio}');
  assert.equal(previews.length, 3);
  const names = new Set(previews.map((p) => p.newName.toLowerCase()));
  assert.equal(names.size, 3);
});
