import type { QuarantineRetentionPolicy, WorkspaceFile } from '../types';

export const DEFAULT_QUARANTINE_RETENTION: QuarantineRetentionPolicy = {
  enabled: false,
  retentionDays: 30,
};

export function normalizeQuarantineRetention(raw: unknown): QuarantineRetentionPolicy {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_QUARANTINE_RETENTION };
  }
  const obj = raw as Partial<QuarantineRetentionPolicy>;
  const days = Number(obj.retentionDays);
  const retentionDays =
    Number.isFinite(days) && days >= 1 && days <= 365
      ? Math.round(days)
      : DEFAULT_QUARANTINE_RETENTION.retentionDays;

  return {
    enabled: Boolean(obj.enabled),
    retentionDays,
    lastSweepAt: typeof obj.lastSweepAt === 'string' ? obj.lastSweepAt : undefined,
  };
}

export function getQuarantineDaysRemaining(
  trashedAt: string | undefined,
  retentionDays: number,
  nowMs = Date.now()
): number {
  if (!trashedAt) return retentionDays;
  const trashedMs = Date.parse(trashedAt);
  if (Number.isNaN(trashedMs)) return retentionDays;
  const expiryMs = trashedMs + retentionDays * 24 * 60 * 60 * 1000;
  return Math.ceil((expiryMs - nowMs) / (24 * 60 * 60 * 1000));
}

export function findExpiredQuarantineFiles(
  files: WorkspaceFile[],
  policy: QuarantineRetentionPolicy,
  nowMs = Date.now()
): WorkspaceFile[] {
  if (!policy.enabled) return [];
  const cutoffMs = policy.retentionDays * 24 * 60 * 60 * 1000;

  return files.filter((f) => {
    if (!f.trashedAt) return false;
    const trashedMs = Date.parse(f.trashedAt);
    if (Number.isNaN(trashedMs)) return false;
    return nowMs - trashedMs >= cutoffMs;
  });
}
