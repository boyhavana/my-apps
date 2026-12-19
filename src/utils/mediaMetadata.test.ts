import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractFlacVorbisTags,
  extractMp3Id3,
  extractMp4AudioTags,
  extractPdfTextSnippet,
} from './mediaMetadata';

function buildId3v23Frame(id: string, text: string, encoding = 3): Uint8Array {
  const textBytes = new TextEncoder().encode(text);
  const payload = new Uint8Array(1 + textBytes.length);
  payload[0] = encoding;
  payload.set(textBytes, 1);

  const frame = new Uint8Array(10 + payload.length);
  for (let i = 0; i < 4; i++) frame[i] = id.charCodeAt(i);
  const dv = new DataView(frame.buffer);
  dv.setUint32(4, payload.length, false);
  frame.set(payload, 10);
  return frame;
}

function buildId3v23Header(frames: Uint8Array[]): Uint8Array {
  const totalBody = frames.reduce((s, f) => s + f.length, 0);
  const out = new Uint8Array(10 + totalBody);
  out[0] = 0x49; // I
  out[1] = 0x44; // D
  out[2] = 0x33; // 3
  out[3] = 3; // v2.3
  out[4] = 0;
  out[5] = 0;
  // synchsafe size
  out[6] = (totalBody >> 21) & 0x7f;
  out[7] = (totalBody >> 14) & 0x7f;
  out[8] = (totalBody >> 7) & 0x7f;
  out[9] = totalBody & 0x7f;
  let pos = 10;
  for (const f of frames) {
    out.set(f, pos);
    pos += f.length;
  }
  return out;
}

test('extractMp3Id3 parses real ID3v2.3 UTF-8 tags including numeric genre codes', () => {
  const head = buildId3v23Header([
    buildId3v23Frame('TIT2', 'Persiana Americana'),
    buildId3v23Frame('TPE1', 'Soda Stereo'),
    buildId3v23Frame('TALB', 'Signos'),
    buildId3v23Frame('TYER', '1986'),
    buildId3v23Frame('TCON', '(17)'),
  ]);

  const meta = extractMp3Id3(head);
  assert.ok(meta);
  assert.equal(meta.title, 'Persiana Americana');
  assert.equal(meta.artist, 'Soda Stereo');
  assert.equal(meta.album, 'Signos');
  assert.equal(meta.year, '1986');
  assert.equal(meta.genre, 'Rock');
});

test('extractMp3Id3 parses ID3v2.2 3-char frames cleanly', () => {
  const payload = new Uint8Array([0, ...new TextEncoder().encode('Cancion V2')]);
  const body = new Uint8Array(6 + payload.length);
  body[0] = 'T'.charCodeAt(0);
  body[1] = 'T'.charCodeAt(0);
  body[2] = '2'.charCodeAt(0);
  body[3] = 0;
  body[4] = 0;
  body[5] = payload.length;
  body.set(payload, 6);

  const head = new Uint8Array(10 + body.length);
  head[0] = 0x49;
  head[1] = 0x44;
  head[2] = 0x33;
  head[3] = 2; // v2.2
  head[9] = body.length;
  head.set(body, 10);

  const meta = extractMp3Id3(head);
  assert.equal(meta?.title, 'Cancion V2');
});

test('extractFlacVorbisTags parses fLaC metadata block 4 comments', () => {
  const comments = ['TITLE=Time', 'ARTIST=Pink Floyd', 'ALBUM=Dark Side', 'DATE=1973', 'GENRE=Rock'];
  const vendor = new TextEncoder().encode('libFLAC');
  const encodedComments = comments.map((c) => new TextEncoder().encode(c));
  const blockLen =
    4 + vendor.length + 4 + encodedComments.reduce((s, c) => s + 4 + c.length, 0);

  const buf = new Uint8Array(4 + 4 + blockLen);
  buf[0] = 0x66; // f
  buf[1] = 0x4c; // L
  buf[2] = 0x61; // a
  buf[3] = 0x43; // C
  buf[4] = 0x84; // last block + type 4 (Vorbis comment)
  buf[5] = (blockLen >> 16) & 0xff;
  buf[6] = (blockLen >> 8) & 0xff;
  buf[7] = blockLen & 0xff;

  const dv = new DataView(buf.buffer);
  let pos = 8;
  dv.setUint32(pos, vendor.length, true);
  pos += 4;
  buf.set(vendor, pos);
  pos += vendor.length;
  dv.setUint32(pos, encodedComments.length, true);
  pos += 4;
  for (const c of encodedComments) {
    dv.setUint32(pos, c.length, true);
    pos += 4;
    buf.set(c, pos);
    pos += c.length;
  }

  const meta = extractFlacVorbisTags(buf);
  assert.equal(meta?.title, 'Time');
  assert.equal(meta?.artist, 'Pink Floyd');
  assert.equal(meta?.year, '1973');
  assert.equal(meta?.genre, 'Rock');
});

test('extractMp4AudioTags extracts iTunes atoms and extractPdfTextSnippet reads PDF runs', () => {
  const m4aDummy = new TextEncoder().encode('ftypM4A \x00\x00\x00\x16\xa9nam\x00\x00\x00\x0edata\x00\x00\x00\x01\x00\x00\x00\x00Hola');
  // Pad cleanly so atomSize matches
  const padded = new Uint8Array(m4aDummy.length + 12);
  padded.set(m4aDummy, 0);
  const view = new DataView(padded.buffer);
  const dataOffset = new TextDecoder('latin1').decode(padded).indexOf('data');
  view.setUint32(dataOffset - 4, 20, false);
  const mp4Meta = extractMp4AudioTags(padded);
  assert.equal(mp4Meta?.title, 'Hola');

  const pdfBytes = new TextEncoder().encode(
    '%PDF-1.4\n/Title (Contrato Arrendamiento 2025)\nBT (Clausula primera) Tj [(Pago ) -10 (mensual)] TJ ET'
  );
  const snippet = extractPdfTextSnippet(pdfBytes);
  assert.ok(snippet);
  assert.match(snippet, /Contrato Arrendamiento 2025/);
  assert.match(snippet, /Clausula primera/);
  assert.match(snippet, /Pago mensual/);
});
