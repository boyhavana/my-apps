import test from 'node:test';
import assert from 'node:assert/strict';
import { createDemoFiles } from '../data/demoWorkspace';
import {
  DEFAULT_QUARANTINE_RETENTION,
  findExpiredQuarantineFiles,
  getQuarantineDaysRemaining,
  normalizeQuarantineRetention,
} from './quarantineRetention';

test('normalizeQuarantineRetention guards invalid values cleanly', () => {
  assert.deepEqual(normalizeQuarantineRetention(null), DEFAULT_QUARANTINE_RETENTION);
  assert.deepEqual(
    normalizeQuarantineRetention({ enabled: true, retentionDays: 15 }),
    { enabled: true, retentionDays: 15, lastSweepAt: undefined }
  );
  assert.equal(normalizeQuarantineRetention({ enabled: true, retentionDays: -5 }).retentionDays, 30);
});

test('findExpiredQuarantineFiles returns only quarantined items past retentionDays when enabled', () => {
  const now = Date.parse('2026-12-18T12:00:00.000Z');
  const files = createDemoFiles().slice(0, 3).map((f, idx) => ({
    ...f,
    trashedAt:
      idx === 0
        ? '2026-11-01T12:00:00.000Z' // 47 days old
        : idx === 1
          ? '2026-12-10T12:00:00.000Z' // 8 days old
          : undefined,
  }));

  assert.equal(
    findExpiredQuarantineFiles(files, { enabled: false, retentionDays: 30 }, now).length,
    0
  );

  const expired = findExpiredQuarantineFiles(files, { enabled: true, retentionDays: 30 }, now);
  assert.equal(expired.length, 1);
  assert.equal(expired[0].id, files[0].id);

  assert.ok(getQuarantineDaysRemaining(files[0].trashedAt, 30, now) <= 0);
  assert.equal(getQuarantineDaysRemaining(files[1].trashedAt, 30, now), 22);
});
