export const SUPPORTED_DOC_MIME_MAP: Record<string, string> = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};

export const SUPPORTED_DOC_MIME_SET = new Set(Object.values(SUPPORTED_DOC_MIME_MAP));

export const SUPPORTED_AUDIO_MIME_MAP: Record<string, string> = {
  mp3: 'audio/mpeg',
  mpeg: 'audio/mpeg',
  wav: 'audio/wav',
  webm: 'audio/webm',
  ogg: 'audio/ogg',
  m4a: 'audio/mp4',
  mp4: 'audio/mp4',
  flac: 'audio/flac',
  aac: 'audio/aac',
};

export const SUPPORTED_AUDIO_MIME_SET = new Set([
  ...Object.values(SUPPORTED_AUDIO_MIME_MAP),
  'audio/mp3',
  'audio/x-wav',
  'audio/wave',
]);

export function resolveDocumentMimeType(filename: string, providedMime?: string): string | null {
  const cleanProvided = (providedMime || '').split(';')[0].trim().toLowerCase();
  if (SUPPORTED_DOC_MIME_SET.has(cleanProvided)) {
    return cleanProvided;
  }
  const ext = filename.split('.').pop()?.trim().toLowerCase() || '';
  return SUPPORTED_DOC_MIME_MAP[ext] ?? null;
}

export function resolveAudioMimeType(filename: string, providedMime?: string): string | null {
  const cleanProvided = (providedMime || '').split(';')[0].trim().toLowerCase();
  if (cleanProvided === 'audio/mp3') return 'audio/mpeg';
  if (cleanProvided === 'audio/x-wav' || cleanProvided === 'audio/wave') return 'audio/wav';
  if (SUPPORTED_AUDIO_MIME_SET.has(cleanProvided)) {
    return cleanProvided;
  }
  const ext = filename.split('.').pop()?.trim().toLowerCase() || '';
  return SUPPORTED_AUDIO_MIME_MAP[ext] ?? null;
}

export function computeCosineSimilarity(a: number[], b: number[]): number {
  if (!a.length || !b.length || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    const va = a[i];
    const vb = b[i];
    dot += va * vb;
    normA += va * va;
    normB += vb * vb;
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

export function rankEmbeddedCandidates<T>(
  queryVector: number[],
  items: Array<{ item: T; vector: number[] }>,
  topK = 12,
  minScore = 0.25
): Array<{ item: T; score: number }> {
  return items
    .map(({ item, vector }) => ({
      item,
      score: computeCosineSimilarity(queryVector, vector),
    }))
    .filter((entry) => entry.score >= minScore)
    .sort((a, b) => b.score - a.score)
    .slice(0, topK);
}

export const DECISION_PRIORITY_CRITERIA = [
  'Descartable o temporal: archivo de caché, descarga incompleta o copia redundante.',
  'Rutina de bajo impacto: instalador antiguo, captura suelta o archivo prescindible.',
  'Archivo útil: foto, canción, video o documento personal que conviene conservar ordenado.',
  'Activo crítico: documento laboral, contrato, presupuesto o recuerdo único de alto valor.',
];

export interface ParsedFileDecision {
  isJunkProbability: number;
  isJunkRecommended: boolean;
  isJunkConfidence: number;
  recommendedAction: 'keep' | 'rename' | 'archive' | 'quarantine';
  actionConfidence: number;
  actionProbabilities: Record<string, number>;
  priorityScore: number;
  priorityNormalizedPct: number;
  priorityLabel: string;
  priorityConfidence: number;
  scopeChoice: string;
  scopeConfidence: number;
}

export function parseDecisionSummary(
  answers: Record<string, unknown> | undefined
): ParsedFileDecision {
  const isJunkAns = answers?.is_junk as
    | { type?: string; noul?: number; confidence?: number }
    | undefined;
  const actionAns = answers?.keep_action as
    | { type?: string; choice?: string; confidence?: number; probabilities?: Record<string, number> }
    | undefined;
  const priorityAns = answers?.priority_score as
    | {
        type?: string;
        score?: number;
        confidence?: number;
        probabilities?: Record<string, number>;
        legend?: Record<string, string>;
      }
    | undefined;
  const scopeAns = answers?.document_scope as
    | { type?: string; choice?: string; confidence?: number }
    | undefined;

  const isJunkProb = typeof isJunkAns?.noul === 'number' ? isJunkAns.noul : 0;
  const isJunkConf = typeof isJunkAns?.confidence === 'number' ? isJunkAns.confidence : 0.5;

  const rawAction = actionAns?.choice;
  const recommendedAction: ParsedFileDecision['recommendedAction'] =
    rawAction === 'keep' ||
    rawAction === 'rename' ||
    rawAction === 'archive' ||
    rawAction === 'quarantine'
      ? rawAction
      : isJunkProb >= 0.72
        ? 'quarantine'
        : 'keep';

  const rawScore = typeof priorityAns?.score === 'number' ? priorityAns.score : 1.5;
  const maxIndex = Math.max(1, DECISION_PRIORITY_CRITERIA.length - 1);
  const priorityNormalizedPct = Math.max(0, Math.min(100, Math.round((rawScore / maxIndex) * 100)));

  let priorityLabel = DECISION_PRIORITY_CRITERIA[Math.round(rawScore)] ?? DECISION_PRIORITY_CRITERIA[1];
  if (priorityAns?.probabilities) {
    const topEntry = Object.entries(priorityAns.probabilities).sort(([, a], [, b]) => b - a)[0];
    if (topEntry?.[0]) {
      priorityLabel =
        priorityAns.legend?.[topEntry[0]] ??
        DECISION_PRIORITY_CRITERIA[Number(topEntry[0])] ??
        priorityLabel;
    }
  }

  return {
    isJunkProbability: isJunkProb,
    isJunkRecommended: isJunkProb >= 0.65,
    isJunkConfidence: isJunkConf,
    recommendedAction,
    actionConfidence: typeof actionAns?.confidence === 'number' ? actionAns.confidence : 0.5,
    actionProbabilities: actionAns?.probabilities ?? {},
    priorityScore: Number(rawScore.toFixed(2)),
    priorityNormalizedPct,
    priorityLabel,
    priorityConfidence: typeof priorityAns?.confidence === 'number' ? priorityAns.confidence : 0.5,
    scopeChoice: typeof scopeAns?.choice === 'string' ? scopeAns.choice : 'personal',
    scopeConfidence: typeof scopeAns?.confidence === 'number' ? scopeAns.confidence : 0.5,
  };
}

export function buildLiveWsUrl(
  path: string,
  params?: Record<string, string>,
  loc?: { protocol: string; host: string }
): string {
  const locationObj =
    loc ?? (typeof window !== 'undefined' ? window.location : { protocol: 'http:', host: 'localhost:3000' });
  const wsProto = locationObj.protocol === 'https:' ? 'wss:' : 'ws:';
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const query = params ? new URLSearchParams(params).toString() : '';
  return `${wsProto}//${locationObj.host}${normalizedPath}${query ? `?${query}` : ''}`;
}
