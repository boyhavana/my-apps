import test from 'node:test';
import assert from 'node:assert/strict';
import {
  base64ToInt16Pcm,
  downsampleFloat32,
  encodeFloat32ChunkToBase64Pcm16k,
  float32ToInt16Pcm,
  int16ToFloat32Pcm,
} from './pcmAudio';

test('float32ToInt16Pcm and base64 roundtrip preserves audio samples accurately', () => {
  const original = new Float32Array([-1, -0.5, 0, 0.5, 0.999]);
  const b64 = encodeFloat32ChunkToBase64Pcm16k(original, 16000);
  const decodedInt16 = base64ToInt16Pcm(b64);
  const decodedFloat = int16ToFloat32Pcm(decodedInt16);

  assert.equal(decodedFloat.length, original.length);
  for (let i = 0; i < original.length; i++) {
    assert.ok(Math.abs(decodedFloat[i] - original[i]) < 0.001);
  }
});

test('downsampleFloat32 reduces 48kHz buffers cleanly to 16kHz length', () => {
  const src = new Float32Array(480);
  for (let i = 0; i < src.length; i++) src[i] = Math.sin(i / 20);
  const down = downsampleFloat32(src, 48000, 16000);
  assert.equal(down.length, 160);
});

test('float32ToInt16Pcm clamps out-of-range amplitudes cleanly', () => {
  const int16 = float32ToInt16Pcm(new Float32Array([-2.5, 2.5]));
  assert.equal(int16[0], -32768);
  assert.equal(int16[1], 32767);
});
